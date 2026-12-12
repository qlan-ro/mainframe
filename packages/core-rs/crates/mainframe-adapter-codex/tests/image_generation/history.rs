use super::*;
use crate::fork_support::{captured_requests, requests_with_method};
use mainframe_adapter_codex::{CodexScanDeps, rollout_reader::RolloutReaderDeps};

#[tokio::test]
async fn only_the_verified_fork_parent_can_supply_an_inherited_image() {
    let home = tempfile::tempdir().unwrap();
    let [parent, sibling] = ["parent", "sibling"].map(|thread| {
        let dir = home.path().join("generated_images").join(thread);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{thread}.png"));
        fs::write(&path, STANDARD.decode(PNG).unwrap()).unwrap();
        json!({"type":"imageGeneration","id":thread,"status":"completed","savedPath":path})
    });
    let session = fork_session(
        home.path(),
        json!([sibling]),
        Some(json!([parent])),
        "thread-1",
        json!("parent"),
    );
    let full = session.load_history().await.unwrap();
    let page = session
        .load_history_window(WindowRequest {
            turns: 1,
            enough: &|_| false,
        })
        .await
        .unwrap()
        .unwrap();
    for messages in [full, page.messages] {
        assert_eq!(messages.len(), 1);
        assert!(messages[0].id.starts_with("parent"));
        assert_eq!(json!(messages[0].content)[0]["data"], PNG);
    }
    let requests = captured_requests(&home.path().join("capture"));
    let reads = requests_with_method(&requests, "thread/read");
    assert_eq!(reads.len(), 2);
    for read in reads {
        assert_eq!(
            read["params"],
            json!({"threadId":"thread-1","includeTurns":false})
        );
    }
    assert_eq!(
        requests_with_method(&requests, "thread/turns/list").len(),
        4
    );
}

#[tokio::test]
async fn mismatched_metadata_cannot_authorize_a_parent_directory() {
    let home = tempfile::tempdir().unwrap();
    let dir = home.path().join("generated_images/parent");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("art.png");
    fs::write(&path, STANDARD.decode(PNG).unwrap()).unwrap();
    let items = json!([{
        "type":"imageGeneration","id":"art","status":"completed","savedPath":path,
        "revisedPrompt":"Clouds"
    }]);
    let session = fork_session(
        home.path(),
        items,
        None,
        "different-thread",
        json!("parent"),
    );
    let page = session
        .load_history_window(WindowRequest {
            turns: 2,
            enough: &|_| true,
        })
        .await
        .unwrap()
        .unwrap();
    for messages in [session.load_history().await.unwrap(), page.messages] {
        assert_eq!(messages.len(), 1);
        assert_eq!(
            json!(messages[0].content),
            json!([{"type":"text","text":"Clouds"}])
        );
    }
}

#[tokio::test]
async fn inline_images_do_not_prevent_history_snapshots() {
    let home = tempfile::tempdir().unwrap();
    let item: Value =
        serde_json::from_str(include_str!("../fixtures/image-generation-0.177.1.json")).unwrap();
    let session = session(home.path(), json!([item]));
    let messages = session.load_history().await.unwrap();
    assert_eq!(messages.len(), 1);
    assert_eq!(
        json!(messages[0].content),
        json!([
            {"type":"text","text":"Blue square"},
            {"type":"image","mediaType":"image/png","data":PNG}
        ])
    );
    assert!(session.history_dependencies().is_some());
    let requests = captured_requests(&home.path().join("capture"));
    assert!(requests_with_method(&requests, "thread/read").is_empty());
}

#[tokio::test]
async fn mixed_child_rollout_keeps_text_commands_and_images_in_rollout_order() {
    let home = tempfile::tempdir().unwrap();
    let dir = home.path().join("generated_images/child");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("art.png");
    fs::write(&path, STANDARD.decode(PNG).unwrap()).unwrap();
    let child = json!({"data":[{"id":"turn-2","status":"completed","items":[
        {"type":"imageGeneration","id":"pending","status":"inProgress","revisedPrompt":"Draft"},
        {"type":"imageGeneration","id":"other","status":"completed","revisedPrompt":"Unrelated"},
        {"type":"agentMessage","id":"caption","text":"Clouds"},
        {"type":"imageGeneration","id":"art","status":"completed","savedPath":path}
    ]}]});
    let blocks = child_blocks(home.path(), "result", child).await;
    assert_eq!(blocks.len(), 5);
    assert_eq!(blocks[0]["text"], "Clouds");
    assert_eq!(blocks[1]["data"], PNG);
    assert_eq!(blocks[2]["input"]["command"], "echo sun");
    assert_eq!(blocks[3]["content"], "sun");
    assert_eq!(blocks[4]["text"], "Blue sky");
}

#[tokio::test]
async fn failed_child_read_keeps_rollout_text_command_and_output() {
    let home = tempfile::tempdir().unwrap();
    let error = json!({"code":-32000,"message":"child unavailable"});
    let blocks = child_blocks(home.path(), "error", error).await;
    assert_eq!(blocks.len(), 3);
    assert_eq!(blocks[0]["text"], "Clouds");
    assert_eq!(blocks[1]["input"]["command"], "echo sun");
    assert_eq!(blocks[2]["content"], "sun");
}

async fn child_blocks(home: &Path, key: &str, response: Value) -> Vec<Value> {
    let rollout = home.join("rollout-child.jsonl");
    let records = [
        json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"turn-2"}}),
        json!({"type":"response_item","payload":{"type":"message","role":"assistant",
            "content":[{"type":"output_text","text":"Clouds"}]}}),
        json!({"type":"response_item","payload":{"type":"function_call","name":"exec_command",
            "call_id":"shell","arguments":r#"{"cmd":"echo sun"}"#}}),
        json!({"type":"event_msg","payload":{"type":"image_generation_end",
            "call_id":"art","status":"completed"}}),
        json!({"type":"response_item","payload":{"type":"image_generation_call","id":"art","status":"completed"}}),
        json!({"type":"response_item","payload":{"type":"function_call_output","call_id":"shell","output":"sun"}}),
        json!({"type":"event_msg","payload":{"type":"item_completed","item":{
            "type":"ImageGeneration","id":"sky","status":"completed"}}}),
        json!({"type":"response_item","payload":{"type":"image_generation_call","id":"pending","status":"in_progress"}}),
        json!({"type":"event_msg","payload":{"type":"task_complete","turn_id":"turn-2"}}),
    ];
    fs::write(&rollout, records.map(|r| r.to_string()).join("\n")).unwrap();
    let (_db, registry) = crate::common::temp_registry(&[("child", None, None, rollout.to_str())]);
    let session = child_session(home, key, response);
    session.set_scan_deps(CodexScanDeps {
        registry,
        question_records: Some(home.into()),
        rollout: RolloutReaderDeps {
            sessions_root: Some(home.into()),
        },
    });
    let messages = session.load_history().await.unwrap();
    assert!(session.history_dependencies().is_none());
    let requests = captured_requests(&home.join("capture"));
    assert!(requests_with_method(&requests, "thread/read").is_empty());
    let pages = requests_with_method(&requests, "thread/turns/list");
    assert_eq!(pages.len(), 3);
    assert_eq!(pages[2]["params"]["threadId"], "child");
    assert_eq!(pages[2]["params"]["cursor"], "older");
    messages
        .iter()
        .flat_map(|m| &m.content)
        .map(|block| json!(block))
        .filter(|b| b["parentToolUseId"] == "card")
        .collect()
}

fn child_session(home: &Path, key: &str, child: Value) -> CodexSession {
    let parent = json!({"data":[{"id":"turn-1","status":"completed","items":[
        {"type":"subAgentActivity","id":"card","kind":"started","agentThreadId":"child","agentPath":"/root/x"}
    ]}]});
    let newest = json!({"data":[{"id":"turn-3","status":"completed","items":[
        {"type":"imageGeneration","id":"sky","status":"completed","revisedPrompt":"Blue sky"}
    ]}],"nextCursor":"older"});
    let cases = format!(
        r#"    thread/turns/list)
      case "$line" in
        *'"cursor":"older"'*) printf '{{"id":%s,"{key}":{child}}}\n' "$id" ;;
        *'"threadId":"child"'*) printf '{{"id":%s,"result":{newest}}}\n' "$id" ;;
        *) printf '{{"id":%s,"result":{parent}}}\n' "$id" ;;
      esac
      ;;
    thread/read) exit 1 ;;"#
    );
    server_session(home, &cases)
}

#[tokio::test]
async fn a_child_uses_its_own_fork_metadata_for_inherited_images() {
    let home = tempfile::tempdir().unwrap();
    let [outer, inner] = ["outer", "inner"].map(|id| {
        let dir = home.path().join("generated_images").join(id);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{id}.png"));
        fs::write(&path, STANDARD.decode(PNG).unwrap()).unwrap();
        json!({"type":"imageGeneration","id":id,"status":"completed","savedPath":path})
    });
    let parent = json!({"data":[{"id":"turn-1","status":"completed","items":[outer,
        {"type":"subAgentActivity","id":"card","kind":"started","agentThreadId":"child","agentPath":"/root/x"}
    ]}]});
    let child = json!({"data":[{"id":"turn-2","status":"completed","items":[outer,inner]}]});
    let cases = format!(
        r#"    thread/turns/list)
      case "$line" in
        *'"threadId":"child"'*) printf '{{"id":%s,"result":{child}}}\n' "$id" ;;
        *) printf '{{"id":%s,"result":{parent}}}\n' "$id" ;;
      esac ;;
    thread/read)
      case "$line" in
        *'"threadId":"child"'*) thread=child; source=inner ;;
        *) thread=thread-1; source=outer ;;
      esac
      printf '{{"id":%s,"result":{{"thread":{{"id":"%s","forkedFromId":"%s"}}}}}}\n' "$id" "$thread" "$source" ;;"#
    );
    let session = server_session(home.path(), &cases);
    let (_db, registry) = crate::common::temp_registry(&[]);
    session.set_scan_deps(CodexScanDeps {
        registry,
        ..CodexScanDeps::default()
    });
    let messages = session.load_history().await.unwrap();
    let images: Vec<_> = messages
        .iter()
        .filter(|m| m.content.iter().any(|b| json!(b)["data"] == PNG))
        .collect();
    assert_eq!(images.len(), 2);
    assert!(images[0].id.starts_with("outer"));
    assert!(images[1].id.starts_with("inner"));
    assert_eq!(json!(images[1].content)[0]["parentToolUseId"], "card");
    let requests = captured_requests(&home.path().join("capture"));
    let reads = requests_with_method(&requests, "thread/read");
    assert_eq!(reads.len(), 2);
    assert!(reads.iter().all(|r| r["params"]["includeTurns"] == false));
}
