use super::*;
use crate::fork_support::executable_setting;
use mainframe_adapter_api::Adapter as _;
use mainframe_adapter_codex::CodexAdapter;

#[tokio::test]
async fn complete_history_reads_every_page_without_hydrating() {
    let dir = tempdir().unwrap();
    let capture = dir.path().join("capture.jsonl");
    let fake = write_fake_app_server(dir.path(), &capture, PAGED_SERVER);
    let session = session(Some("thread-1"), None, &fake);
    let messages = session.load_history().await.unwrap();
    assert_eq!(message_texts(&messages), ["ONE", "TWO", "THREE"]);
    let requests = captured_requests(&capture);
    assert!(requests_with_method(&requests, "thread/read").is_empty());
    let pages = requests_with_method(&requests, "thread/turns/list");
    assert_eq!(pages.len(), 2);
    assert!(pages.iter().all(|p| p["params"]["limit"] == 100));
    assert!(pages.iter().all(|p| p["params"]["itemsView"] == "full"));
}

#[tokio::test]
async fn a_reopened_chat_reads_its_history_with_the_cli_path_from_settings() {
    let dir = tempdir().unwrap();
    let capture = dir.path().join("capture.jsonl");
    let fake = write_fake_app_server(dir.path(), &capture, PAGED_SERVER);
    let adapter = CodexAdapter::default().with_settings(executable_setting(&fake));
    let session = adapter.create_session(options(Some("thread-1"), None));
    assert_eq!(
        message_texts(&session.load_history().await.unwrap()),
        ["ONE", "TWO", "THREE"]
    );
}

#[tokio::test]
async fn complete_history_keeps_the_fork_cap_across_pages() {
    let dir = tempdir().unwrap();
    let capture = dir.path().join("capture.jsonl");
    let fake = write_fake_app_server(dir.path(), &capture, PAGED_SERVER);
    let session = session(
        None,
        Some(ForkSource {
            source_session_id: "thread-1".to_string(),
            resume_path: None,
            last_turn_id: Some("turn-2".to_string()),
        }),
        &fake,
    );
    assert_eq!(
        message_texts(&session.load_history().await.unwrap()),
        ["ONE", "TWO"]
    );
    assert!(requests_with_method(&captured_requests(&capture), "thread/read").is_empty());
}

#[tokio::test]
async fn full_items_keep_large_mcp_arguments_and_output() {
    use mainframe_types::chat::{MessageContent, MessageContentNode};
    use serde_json::json;
    let dir = tempdir().unwrap();
    let capture = dir.path().join("capture.jsonl");
    let arguments = "argument".repeat(4096);
    let output = "output".repeat(4096);
    let page = json!({"data":[{"id":"turn-1","status":"completed","items":[{
        "id":"tool-1","type":"mcpToolCall","server":"fixture","tool":"read",
        "arguments":{"query":arguments},"status":"completed",
        "result":{"content":[{"type":"text","text":output}]}
    }]}],"nextCursor":null});
    let server = format!(
        r#"    thread/turns/list)
      printf '{{"id":%s,"result":{page}}}\n' "$id"
      ;;"#
    );
    let fake = write_fake_app_server(dir.path(), &capture, &server);
    let messages = session(Some("thread-1"), None, &fake)
        .load_history()
        .await
        .unwrap();
    let MessageContent::Node(MessageContentNode::ToolUse { input, .. }) = &messages[0].content[0]
    else {
        panic!("expected MCP call");
    };
    assert_eq!(input["query"], arguments);
    let MessageContent::Node(MessageContentNode::ToolResult { content, .. }) =
        &messages[1].content[0]
    else {
        panic!("expected MCP result");
    };
    assert!(content.contains(&output));
    assert_eq!(
        requests_with_method(&captured_requests(&capture), "thread/turns/list")[0]["params"]["itemsView"],
        "full"
    );
}

#[tokio::test]
async fn complete_history_rejects_repeated_cursors_and_later_page_errors() {
    for (name, reply, expected) in [
        (
            "cycle",
            r#"{"result":{"data":[],"nextCursor":"again"}}"#,
            "repeated a history page cursor",
        ),
        (
            "later failure",
            r#"{"error":{"code":-32600,"message":"page unavailable"}}"#,
            "page unavailable",
        ),
    ] {
        let dir = tempdir().unwrap();
        let capture = dir.path().join("capture.jsonl");
        let response = &reply[1..];
        let server = format!(
            r#"    thread/turns/list)
          if printf '%s' "$line" | grep -q '"cursor"'; then
            printf '{{"id":%s,{response}\n' "$id"
          else
            printf '{{"id":%s,"result":{{"data":[],"nextCursor":"again"}}}}\n' "$id"
          fi
          ;;"#
        );
        let fake = write_fake_app_server(dir.path(), &capture, &server);
        let session = session(Some("thread-1"), None, &fake);
        let rollout = dir.path().join("rollout-thread-1.jsonl");
        std::fs::write(&rollout, []).unwrap();
        let (_db, registry) = common::temp_registry(&[("thread-1", None, None, rollout.to_str())]);
        session.set_scan_deps(mainframe_adapter_codex::CodexScanDeps {
            registry,
            rollout: mainframe_adapter_codex::rollout_reader::RolloutReaderDeps {
                sessions_root: Some(dir.path().into()),
            },
            question_records: Some(dir.path().into()),
        });
        let error = session.load_history().await.unwrap_err();
        assert!(error.to_string().contains(expected), "{name}: {error}");
        assert!(requests_with_method(&captured_requests(&capture), "thread/read").is_empty());
    }
}
