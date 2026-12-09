//! Reconstructing the Codex "unified exec" tool from the rollout JSONL:
//! a `custom_tool_call` `name:"exec"` whose `input` is a
//! JS snippet wrapping `tools.exec_command({...})`, paired with a
//! `custom_tool_call_output` whose `output` is an array of `input_text`
//! blocks rather than the plain string every other tool call kind uses.
//!
//! The reader must accept array-shaped `custom_tool_call_output` entries
//! and pair them with their `exec` calls.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_adapter_codex::item_types::ThreadItem;
use mainframe_adapter_codex::rollout_reader::{RolloutReaderDeps, read_rollout_items};
use serde_json::json;
use tempfile::TempDir;

fn deps(root: &TempDir) -> RolloutReaderDeps {
    RolloutReaderDeps {
        sessions_root: Some(root.path().to_path_buf()),
    }
}

fn write_rollout(root: &TempDir, thread_id: &str, lines: &[String]) -> String {
    let path = root.path().join(format!("rollout-mf339-{thread_id}.jsonl"));
    std::fs::write(&path, lines.join("\n")).unwrap();
    path.to_string_lossy().to_string()
}

fn message_line(role: &str, text: &str) -> String {
    json!({
        "type": "response_item",
        "payload": {
            "type": "message",
            "role": role,
            "content": [{"type": "output_text", "text": text}],
        }
    })
    .to_string()
}

/// The real wrapper the modern Codex shell tool writes to the rollout: a JS
/// snippet calling `tools.exec_command({...})`, where the object literal is
/// exactly what `handle_custom_tool_call` must brace-match and parse.
fn unified_exec_call_line(call_id: &str, cmd: &serde_json::Value, workdir: &str) -> String {
    let inner = json!({"cmd": cmd, "workdir": workdir}).to_string();
    let input = format!("const r = await tools.exec_command({inner}); text(r.output);");
    json!({
        "type": "response_item",
        "payload": {
            "type": "custom_tool_call",
            "status": "completed",
            "call_id": call_id,
            "name": "exec",
            "input": input,
        }
    })
    .to_string()
}

/// Array-shaped `output`, as the real rollout carries it — not the plain
/// string every other `custom_tool_call_output` payload uses.
fn unified_exec_output_line(call_id: &str, texts: &[&str]) -> String {
    let output: Vec<serde_json::Value> = texts
        .iter()
        .map(|t| json!({"type": "input_text", "text": t}))
        .collect();
    json!({
        "type": "response_item",
        "payload": {
            "type": "custom_tool_call_output",
            "call_id": call_id,
            "output": output,
        }
    })
    .to_string()
}

fn custom_tool_call_line(call_id: &str, name: &str, input: &str) -> String {
    json!({
        "type": "response_item",
        "payload": {
            "type": "custom_tool_call",
            "status": "completed",
            "call_id": call_id,
            "name": name,
            "input": input,
        }
    })
    .to_string()
}

#[tokio::test]
async fn unified_exec_cmd_given_as_an_array_is_joined_with_spaces() {
    let root = tempfile::tempdir().unwrap();
    let lines = vec![
        unified_exec_call_line(
            "call_exec_2",
            &json!(["gh", "pr", "create", "--title", "x"]),
            "/tmp/mf339",
        ),
        unified_exec_output_line("call_exec_2", &["done\n"]),
    ];
    let path = write_rollout(&root, "thread_unified_2", &lines);
    let items = read_rollout_items(&path, Some("thread_unified_2"), Some(&deps(&root))).await;

    assert_eq!(
        items.len(),
        1,
        "expected one CommandExecution, got {items:?}"
    );
    let ThreadItem::CommandExecution(c) = &items[0] else {
        panic!("expected CommandExecution, got {:?}", items[0])
    };
    assert_eq!(c.command, "gh pr create --title x");
}

#[tokio::test]
async fn unified_exec_malformed_input_is_skipped_without_panicking_and_neighbours_still_parse() {
    let root = tempfile::tempdir().unwrap();
    let lines = vec![
        message_line("assistant", "before the bad call"),
        custom_tool_call_line(
            "call_exec_bad",
            "exec",
            "not a parseable exec_command wrapper",
        ),
        unified_exec_output_line("call_exec_bad", &["should never surface\n"]),
        message_line("assistant", "after the bad call"),
    ];
    let path = write_rollout(&root, "thread_unified_3", &lines);
    let items = read_rollout_items(&path, Some("thread_unified_3"), Some(&deps(&root))).await;

    assert_eq!(
        items.len(),
        2,
        "expected only the two neighboring messages, no phantom item for the malformed pair, got {items:?}"
    );
    assert!(matches!(&items[0], ThreadItem::AgentMessage(m) if m.text == "before the bad call"));
    assert!(
        matches!(items.last(), Some(ThreadItem::AgentMessage(m)) if m.text == "after the bad call")
    );
}
