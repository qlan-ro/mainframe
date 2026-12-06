//! `html_render` (todo #437) through Codex history replay and the live stream:
//! the call keeps its Mainframe tool name but not its document, and its result
//! keeps the preview reference.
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
use mainframe_types::chat::ChatMessage;
use serde_json::{Value, json};

fn convert(v: Value) -> Vec<ChatMessage> {
    let items: Vec<ThreadItem> = serde_json::from_value(v).unwrap();
    convert_thread_items(&items, "chat1", &HashMap::new(), &HashMap::new())
}

fn content_json(m: &ChatMessage) -> Value {
    serde_json::to_value(&m.content).unwrap()
}

/// `html_render` (todo #437) replays as the `mcp__mainframe__html_render`
/// call with the reference inside the JSON-encoded content array; the
/// client's `parseHtmlPreviewRef` reads exactly this text.
#[test]
fn replays_an_html_render_call_with_its_reference_in_the_result_text() {
    let reference = r#"{"previewId":"hp_0123","title":"Chart","bytes":42}"#;
    let out = convert(json!([
        {
            "id": "i4",
            "type": "mcpToolCall",
            "server": "mainframe",
            "tool": "html_render",
            "arguments": { "html": "<p>x</p>", "title": "Chart" },
            "result": {
                "content": [{ "type": "text", "text": reference }],
                "structuredContent": serde_json::from_str::<Value>(reference).unwrap(),
                "_meta": null
            },
            "error": null,
            "status": "completed",
        }
    ]));
    assert_eq!(out.len(), 2);
    assert_eq!(
        content_json(&out[0])[0]["name"],
        json!("mcp__mainframe__html_render")
    );
    assert_eq!(
        content_json(&out[0])[0]["input"],
        json!({ "title": "Chart", "htmlBytes": 8 })
    );
    let result = &content_json(&out[1])[0];
    assert_eq!(result["toolUseId"], json!("i4"));
    assert_eq!(result["isError"], json!(false));
    assert_eq!(
        result["content"],
        json!(
            r#"[{"text":"{\"previewId\":\"hp_0123\",\"title\":\"Chart\",\"bytes\":42}","type":"text"}]"#
        )
    );
}

/// The live stream drops the document too, so a running chat holds no more
/// than a reloaded one.
#[test]
fn live_html_render_call_keeps_no_document() {
    let rec = Recorder::new();
    let item = json!({
        "id": "i4", "type": "mcpToolCall", "server": "mainframe", "tool": "html_render",
        "arguments": { "html": "<p>x</p>" },
        "result": null, "error": { "message": "html is too large" }, "status": "failed",
    });
    handle_notification(
        "item/completed",
        &json!({ "threadId": "t", "turnId": "turn", "item": item }),
        &rec.sink(),
        &mut CodexSessionState::default(),
    );
    let call = serde_json::to_value(&rec.messages()[0][0]).unwrap();
    assert_eq!(call["name"], json!("mcp__mainframe__html_render"));
    assert_eq!(call["input"], json!({ "htmlBytes": 8 }));
}
