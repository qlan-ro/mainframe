use super::*;
use crate::fork_support::{captured_requests, requests_with_method};
use mainframe_adapter_codex::{CodexScanDeps, rollout_reader::RolloutReaderDeps};

#[tokio::test]
async fn only_the_verified_fork_parent_can_supply_an_inherited_image() {
    let home = tempfile::tempdir().unwrap();
    let items = ["parent", "sibling"].map(|thread| {
        let dir = home.path().join("generated_images").join(thread);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{thread}.png"));
        fs::write(&path, STANDARD.decode(PNG).unwrap()).unwrap();
        json!({"type":"imageGeneration","id":thread,"status":"completed","savedPath":path})
    });
    let session = fork_session(home.path(), json!(items), "thread-1", json!("parent"));
    let full = session.load_history().await.unwrap();
    let page = session
        .load_history_window(WindowRequest {
            turns: 2,
            enough: &|_| true,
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
    assert_eq!(
        reads[1]["params"],
        json!({"threadId":"thread-1","includeTurns":false})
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
    let session = fork_session(home.path(), items, "different-thread", json!("parent"));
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
    let session = session(
        home.path(),
        json!([{
            "type":"imageGeneration","id":"inline","status":"completed","result":PNG,
            "savedPath":"/missing.png"
        }]),
    );
    let messages = session.load_history().await.unwrap();
    assert_eq!(json!(messages[0].content)[0]["data"], PNG);
    assert!(session.history_dependencies().is_some());
}

#[tokio::test]
async fn mixed_child_rollout_keeps_text_commands_and_images_in_rollout_order() {
    let home = tempfile::tempdir().unwrap();
    let dir = home.path().join("generated_images/child");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("art.png");
    fs::write(&path, STANDARD.decode(PNG).unwrap()).unwrap();
    let child = json!({"thread":{"id":"child","turns":[{"id":"turn-2","status":"completed","items":[
        {"type":"imageGeneration","id":"pending","status":"inProgress","revisedPrompt":"Draft"},
        {"type":"imageGeneration","id":"other","status":"completed","revisedPrompt":"Unrelated"},
        {"type":"imageGeneration","id":"sky","status":"completed","revisedPrompt":"Blue sky"},
        {"type":"agentMessage","id":"caption","text":"Clouds"},
        {"type":"imageGeneration","id":"art","status":"completed","savedPath":path}
    ]}]}});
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
    messages
        .iter()
        .flat_map(|m| &m.content)
        .map(|block| json!(block))
        .filter(|b| b["parentToolUseId"] == "card")
        .collect()
}

fn child_session(home: &Path, key: &str, child: Value) -> CodexSession {
    let parent = json!({"thread":{"id":"thread-1","turns":[{"id":"turn-1","status":"completed","items":[
        {"type":"subAgentActivity","id":"card","kind":"started","agentThreadId":"child","agentPath":"/root/x"}
    ]}]}});
    let cases = format!(
        r#"    thread/read)
      case "$line" in
        *'"threadId":"child"'*) printf '{{"id":%s,"{key}":{child}}}\n' "$id" ;;
        *) printf '{{"id":%s,"result":{parent}}}\n' "$id" ;;
      esac
      ;;"#
    );
    server_session(home, &cases)
}
