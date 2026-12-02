//! A declined Codex call never ran (#563): live and in history, its result is
//! a refusal that says so, never the item's "OK" or the patch it proposed.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]
mod common;

use common::Recorder;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_adapter_codex::history::convert_thread_items;
use mainframe_adapter_codex::item_types::ThreadItem;
use serde_json::{Value, json};
use std::collections::HashMap;

const NEVER_RAN: &str = "The user declined this, so it never ran.";

fn declined_patch() -> Value {
    json!({
        "type": "fileChange", "id": "f", "status": "declined",
        "changes": [{ "path": "a.ts", "kind": { "type": "update", "move_path": null }, "diff": "@@ -1 +1 @@\n-a\n+b\n" }],
    })
}

fn declined_command() -> Value {
    json!({
        "type": "commandExecution", "id": "c", "command": "rm -rf build", "status": "declined",
        "aggregatedOutput": "", "exitCode": null,
    })
}

fn assert_refusal(result: &Value) {
    assert_eq!(result["denied"], json!(true), "{result}");
    assert_eq!(result["content"], json!(NEVER_RAN), "{result}");
    assert!(result.get("structuredPatch").is_none(), "{result}");
}

#[test]
fn declined_calls_arrive_live_as_refusals_that_never_ran() {
    for item in [declined_patch(), declined_command()] {
        let rec = Recorder::new();
        handle_notification(
            "item/completed",
            &json!({ "threadId": "t", "turnId": "turn", "item": item }),
            &rec.sink(),
            &mut CodexSessionState::default(),
        );
        let results = rec.tool_results();
        assert_eq!(results.len(), 1, "{item}");
        assert_refusal(&serde_json::to_value(&results[0][0]).unwrap());
    }
}

#[test]
fn declined_calls_reload_as_refusals_that_never_ran() {
    let items: Vec<ThreadItem> =
        serde_json::from_value(json!([declined_patch(), declined_command()])).unwrap();
    let history = convert_thread_items(&items, "chat", &HashMap::new(), &HashMap::new());
    let results: Vec<Value> = history
        .iter()
        .filter(|m| m.id.ends_with(":result"))
        .map(|m| serde_json::to_value(&m.content[0]).unwrap())
        .collect();
    assert_eq!(results.len(), 2);
    results.iter().for_each(assert_refusal);
}
