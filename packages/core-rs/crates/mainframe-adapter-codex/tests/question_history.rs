//! A kept Codex question comes back on a history reload: `load_history`
//! against a fake `codex app-server` whose turn has no item for the request,
//! as Codex's own `thread/read` returns it.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::fork_support;

use std::sync::Arc;

use fork_support::{options, write_fake_app_server};
use mainframe_adapter_api::AdapterSession;
use mainframe_adapter_codex::{CodexScanDeps, CodexSession};
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_runtime::ResolvedPath;
use mainframe_types::chat::{MessageContent, MessageContentNode};
use serde_json::json;
use tempfile::tempdir;

const TURN: &str = r#"{"id":"turn-1","status":"completed","items":[{"type":"userMessage","id":"u1","content":[{"type":"text","text":"Export it"}]},{"type":"agentMessage","id":"a1","text":"Let me ask."},{"type":"agentMessage","id":"a2","text":"Thanks."}]}"#;

/// Answers both reads, whole and paged, with the one turn.
fn server() -> String {
    format!(
        r#"    thread/read)
      printf '{{"id":%s,"result":{{"thread":{{"id":"thread-1","turns":[{TURN}]}}}}}}\n' "$id"
      ;;
    thread/turns/list)
      printf '{{"id":%s,"result":{{"data":[{TURN}],"nextCursor":null}}}}\n' "$id"
      ;;"#
    )
}

#[tokio::test]
async fn a_kept_question_is_rebuilt_after_the_item_it_followed() {
    let dir = tempdir().unwrap();
    let records = dir.path().join("data");
    std::fs::create_dir_all(records.join("codex-question-records")).unwrap();
    // The record format `question_record::save` writes.
    let record = json!({
        "id": "call-1",
        "turnId": "turn-1",
        "afterItemId": "a1",
        "questions": [{ "id": "format", "question": "Format?", "options": [{ "label": "GIF" }] }],
        "answers": { "format": { "options": ["GIF"] } },
    });
    std::fs::write(
        records.join("codex-question-records/turn-1.jsonl"),
        format!("{record}\n"),
    )
    .unwrap();
    let capture = dir.path().join("capture.jsonl");
    let fake = write_fake_app_server(dir.path(), &capture, &server());
    let session = CodexSession::new(
        options(Some("thread-1"), None),
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        Arc::new(BackgroundTaskTracker::new()),
    );
    session.set_history_executable(fake.to_str().unwrap());
    session.set_scan_deps(CodexScanDeps {
        question_records: Some(records),
        ..CodexScanDeps::default()
    });

    let messages = session.load_history().await.unwrap();

    let ids: Vec<_> = messages.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(ids, ["u1", "a1", "call-1", "call-1:result", "a2"]);
    let MessageContent::Node(MessageContentNode::ToolUse { name, input, .. }) =
        &messages[2].content[0]
    else {
        panic!("the question's call");
    };
    assert_eq!(name, "AskUserQuestion");
    assert_eq!(input["questions"], record["questions"]);
    let MessageContent::Node(MessageContentNode::ToolResult { content, .. }) =
        &messages[3].content[0]
    else {
        panic!("the question's result");
    };
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(content).unwrap(),
        json!({ "answers": record["answers"] })
    );
}
