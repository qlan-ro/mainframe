use mainframe_types::acp::extensions::PromptDelivery;
use mainframe_types::acp::jsonrpc::error_codes::INVALID_PARAMS;
use serde_json::{Value, json};

use super::*;

fn params(prompt: Value, extra: Value) -> Option<Value> {
    let mut params = json!({ "sessionId": "chat_1", "prompt": prompt });
    params
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().cloned().unwrap_or_default());
    Some(params)
}

fn text(text: &str) -> Value {
    json!({ "type": "text", "text": text })
}

fn link(name: &str, extra: Value) -> Value {
    let mut block =
        json!({ "type": "resource_link", "uri": format!("file:///w/{name}"), "name": name });
    block
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().cloned().unwrap_or_default());
    block
}

#[test]
fn the_agent_receives_every_block_in_order_as_one_text() {
    let none = Value::Null;
    for (case, prompt, expected) in [
        (
            "adjacent text joins without a separator",
            json!([text("Run "), text("the"), text(" tests")]),
            "Run the tests",
        ),
        (
            "a link sits between the words around it",
            json!([text("Compare"), link("a.md", none.clone()), text("and fix")]),
            "Compare [a.md](file:///w/a.md) and fix",
        ),
        (
            "punctuation stays attached and a title labels the link",
            json!([
                text("See ("),
                link("b.md", json!({"title": "Notes"})),
                text("), then")
            ]),
            "See ([Notes](file:///w/b.md)), then",
        ),
        (
            "a link alone",
            json!([link("c.md", none.clone())]),
            "[c.md](file:///w/c.md)",
        ),
    ] {
        let parsed = parse_prompt(params(prompt, json!({}))).unwrap();
        assert_eq!(parsed.text, expected, "{case}");
    }
}

#[test]
fn a_malformed_or_unsupported_prompt_is_invalid_params() {
    let long = "k".repeat(256);
    for (case, prompt, extra, says) in [
        (
            "empty prompt",
            json!([]),
            json!({}),
            "at least one content block",
        ),
        ("blank text", json!([text("  ")]), json!({}), "no text"),
        (
            "image",
            json!([text("a"), {"type": "image", "data": "", "mimeType": "image/png"}]),
            json!({}),
            "prompt[1]: image content is not supported",
        ),
        (
            "audio",
            json!([{"type": "audio", "data": "", "mimeType": "audio/wav"}]),
            json!({}),
            "audio content is not supported",
        ),
        (
            "embedded resource",
            json!([{"type": "resource", "resource": {"uri": "x", "text": "y"}}]),
            json!({}),
            "resource content is not supported",
        ),
        (
            "future type",
            json!([{"type": "video"}]),
            json!({}),
            "unknown content type \"video\"",
        ),
        (
            "unadvertised custom type",
            json!([{"type": "_x.dev/sketch"}]),
            json!({}),
            "unknown content type",
        ),
        (
            "no type",
            json!([{"text": "a"}]),
            json!({}),
            "needs a string \"type\"",
        ),
        (
            "text without text",
            json!([{"type": "text"}]),
            json!({}),
            "text needs a string \"text\"",
        ),
        (
            "link without uri",
            json!([{"type": "resource_link", "name": "a"}]),
            json!({}),
            "needs a string \"uri\"",
        ),
        (
            "empty key",
            json!([text("a")]),
            json!({"idempotencyKey": ""}),
            "idempotencyKey",
        ),
        (
            "key too long",
            json!([text("a")]),
            json!({"idempotencyKey": long}),
            "idempotencyKey",
        ),
        (
            "key not a string",
            json!([text("a")]),
            json!({"idempotencyKey": 7}),
            "invalid type",
        ),
        (
            "unknown delivery",
            json!([text("a")]),
            json!({"_meta": {"_mainframe.dev": {"delivery": "later"}}}),
            "_mainframe.dev",
        ),
        (
            "unsafe command",
            json!([text("/x")]),
            json!({"_meta": {"_mainframe.dev": {"command": {"name": "a;b", "source": "user"}}}}),
            "command.name",
        ),
        (
            "command without source",
            json!([text("/x")]),
            json!({"_meta": {"_mainframe.dev": {"command": {"name": "x", "source": ""}}}}),
            "command.source",
        ),
    ] {
        let error = parse_prompt(params(prompt, extra)).expect_err(case);
        assert_eq!(error.code, INVALID_PARAMS, "{case}");
        assert!(error.message.contains(says), "{case}: {}", error.message);
    }
}

#[test]
fn a_key_and_the_mainframe_context_are_read_but_optional() {
    let key = "k".repeat(255);
    let parsed = parse_prompt(params(
        json!([text(" ")]),
        json!({
            "idempotencyKey": key,
            "_meta": {"_mainframe.dev": {"delivery": "steer_only", "attachmentIds": ["a1"]}, "other.dev/x": 1},
        }),
    ))
    .unwrap();
    assert_eq!(parsed.idempotency_key.as_deref(), Some(key.as_str()));
    assert_eq!(parsed.send.delivery, Some(PromptDelivery::SteerOnly));

    let plain = parse_prompt(params(
        json!([text("a")]),
        json!({"idempotencyKey": null, "_meta": {"_mainframe.dev": null}}),
    ))
    .unwrap();
    assert_eq!((plain.idempotency_key, plain.send.delivery), (None, None));
}

#[test]
fn cancel_notifications_name_their_target_or_are_dropped() {
    assert_eq!(
        parse_cancel(Some(json!({"sessionId": "chat_1"}))).as_deref(),
        Some("chat_1")
    );
    assert_eq!(parse_cancel(Some(json!({}))), None);
    assert_eq!(
        parse_cancel_request(Some(json!({"requestId": "r-1"}))),
        Some(mainframe_types::acp::jsonrpc::RequestId::String(
            "r-1".into()
        ))
    );
    assert_eq!(parse_cancel_request(None), None);
}
