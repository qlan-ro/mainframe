//! A look at the screen through Codex history replay, the live
//! stream: only its row stays, never the image or typed text.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::common;

use std::collections::HashMap;

use common::Recorder;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_adapter_codex::history::convert_thread_items;
use mainframe_adapter_codex::item_types::ThreadItem;
use serde_json::{Value, json};

const TEXT: &str = "[mainframe computer] Pressed Save in Notes\n\n{\"value\":\"hunter2\"}";

fn content() -> Value {
    json!([
        { "type": "text", "text": TEXT },
        { "type": "image", "data": "PIXELS", "mimeType": "image/png" }
    ])
}

fn call(tool: &str) -> Value {
    json!({
        "id": "i1", "type": "mcpToolCall", "server": "mainframe", "tool": tool,
        "arguments": { "observationId": "o1", "actions": [{ "kind": "setText", "text": "hunter2" }] },
        "result": { "content": content(), "structuredContent": null, "_meta": null },
        "error": null, "status": "completed",
    })
}

fn assert_only_the_row(kept: &str) {
    assert!(kept.contains("Pressed Save in Notes"), "{kept}");
    assert!(
        !kept.contains("PIXELS") && !kept.contains("hunter2"),
        "{kept}"
    );
}

#[test]
fn neither_replay_nor_the_live_stream_keeps_the_screen() {
    for tool in ["computer_act", "computer_observe"] {
        let items: Vec<ThreadItem> = serde_json::from_value(json!([call(tool)])).unwrap();
        let replay = convert_thread_items(&items, "chat1", &HashMap::new(), &HashMap::new());
        assert_only_the_row(&serde_json::to_string(&replay).unwrap());

        let rec = Recorder::new();
        let params = json!({ "threadId": "t", "turnId": "turn", "item": call(tool) });
        let mut state = CodexSessionState::default();
        handle_notification("item/completed", &params, &rec.sink(), &mut state);
        let live = json!([rec.messages(), rec.tool_results()]).to_string();
        assert_only_the_row(&live);
    }
}
