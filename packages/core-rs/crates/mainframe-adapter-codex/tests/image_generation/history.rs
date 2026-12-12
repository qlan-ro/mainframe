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
async fn mixed_child_rollout_keeps_text_and_saved_image_under_the_card() {
    let home = tempfile::tempdir().unwrap();
    let dir = home.path().join("generated_images/child");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("art.png");
    fs::write(&path, STANDARD.decode(PNG).unwrap()).unwrap();
    let rollout = home.path().join("rollout-child.jsonl");
    let text = json!({"type":"response_item","payload":{"type":"message","role":"assistant",
        "content":[{"type":"output_text","text":"Clouds"}]}});
    let image = json!({"type":"event_msg","payload":{"type":"image_generation_end",
        "call_id":"art","saved_path":path,"status":"completed"}});
    fs::write(&rollout, format!("{text}\n{image}\n")).unwrap();
    let (_db, registry) = crate::common::temp_registry(&[("child", None, None, rollout.to_str())]);
    let session = child_session(home.path(), &path);
    session.set_scan_deps(CodexScanDeps {
        registry,
        question_records: Some(home.path().into()),
        rollout: RolloutReaderDeps {
            sessions_root: Some(home.path().into()),
        },
    });
    let messages = session.load_history().await.unwrap();
    let blocks: Vec<_> = messages
        .iter()
        .flat_map(|m| &m.content)
        .map(|block| json!(block))
        .filter(|b| b["parentToolUseId"] == "card")
        .collect();
    assert_eq!(blocks.len(), 2);
    assert_eq!(blocks[0]["text"], "Clouds");
    assert_eq!(blocks[1]["data"], PNG);
    assert!(session.history_dependencies().is_none());
}

fn child_session(home: &Path, path: &Path) -> CodexSession {
    let parent = json!({"id":"thread-1","turns":[{"id":"turn-1","status":"completed","items":[
        {"type":"subAgentActivity","id":"card","kind":"started","agentThreadId":"child","agentPath":"/root/x"}
    ]}]});
    let child = json!({"id":"child","turns":[{"id":"turn-2","status":"completed","items":[
        {"type":"agentMessage","id":"caption","text":"Clouds"},
        {"type":"imageGeneration","id":"art","status":"completed","savedPath":path}
    ]}]});
    let cases = format!(
        r#"    thread/read)
      case "$line" in
        *'"threadId":"child"'*) thread='{child}' ;;
        *) thread='{parent}' ;;
      esac
      printf '{{"id":%s,"result":{{"thread":%s}}}}\n' "$id" "$thread"
      ;;"#
    );
    server_session(home, &cases)
}
