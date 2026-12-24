//! What a Codex tool's row opens on, the same live and reloaded.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::collections::HashMap;

use crate::common::Recorder;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_adapter_codex::history::convert_thread_items;
use mainframe_adapter_codex::item_types::ThreadItem;
use serde_json::{Value, json};

/// The item's call and result blocks, as the live stream and a reload give them.
fn live_and_reloaded(item: &Value) -> [(Value, Value); 2] {
    let rec = Recorder::new();
    handle_notification(
        "item/completed",
        &json!({ "threadId": "t", "turnId": "turn", "item": item }),
        &rec.sink(),
        &mut CodexSessionState::default(),
    );
    let items: Vec<ThreadItem> = serde_json::from_value(json!([item])).unwrap();
    let history = convert_thread_items(&items, "chat", &HashMap::new(), &HashMap::new());
    [
        (json!(rec.messages()[0][0]), json!(rec.tool_results()[0][0])),
        (json!(history[0].content[0]), json!(history[1].content[0])),
    ]
}

fn mcp_call(content: &Value) -> Value {
    json!({
        "id": "shot", "type": "mcpToolCall", "server": "playwright",
        "tool": "browser_take_screenshot", "arguments": {}, "status": "completed",
        "result": { "content": content, "structuredContent": null, "_meta": null }, "error": null,
    })
}

#[test]
fn connected_tool_text_reads_plainly_and_pictures_arrive_as_images() {
    let text = |text: &str| json!({ "type": "text", "text": text });
    let picture = json!({ "type": "image", "data": "aGk=", "mimeType": "image/png" });
    let shown = json!([{ "mediaType": "image/png", "data": "aGk=" }]);
    let link = json!({ "type": "resource_link", "uri": "file:///a" });
    for (content, expected, images) in [
        (json!([text("Saved"), picture]), "Saved", shown.clone()),
        (json!([picture]), "", shown),
        (json!([text("one"), text("two")]), "one\ntwo", Value::Null),
        (
            json!([link]),
            r#"{"type":"resource_link","uri":"file:///a"}"#,
            Value::Null,
        ),
        (json!([]), "", Value::Null),
    ] {
        for (_, result) in live_and_reloaded(&mcp_call(&content)) {
            assert_eq!(result["content"], expected, "{content}");
            assert_eq!(result["images"], images, "{content}");
        }
    }
}
