use mainframe_types::acp::extensions::PromptDelivery;
use mainframe_types::acp::jsonrpc::error_codes::INVALID_PARAMS;
use mainframe_types::content::LeafContent;
use mainframe_types::file_reference::FILE_REFERENCE_MAX_BYTES;
use mainframe_types::turn_context::TURN_CONTEXT_MAX_BYTES;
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
        (
            "brackets in a label and spaces in a URI stay one link",
            json!([{"type": "resource_link", "uri": "file:///w/my (1).md", "name": "a [b]"}]),
            "[a \\[b\\]](<file:///w/my (1).md>)",
        ),
    ] {
        let parsed = parse_prompt(params(prompt, json!({}))).unwrap();
        assert_eq!(parsed.text, expected, "{case}");
    }
}

#[test]
fn the_user_message_keeps_text_and_links_in_prompt_order() {
    let described = json!({
        "title": "Notes", "description": "Review notes", "mimeType": "text/markdown",
        "size": 12, "annotations": {"priority": 1}, "_meta": {"x.dev/k": 1},
    });
    let prompt = json!([
        text("Compare "),
        text(""),
        text("both"),
        link("a.md", described),
        link("b.md", json!({"title": null})),
        text("."),
    ]);
    let parsed = parse_prompt(params(prompt, json!({}))).unwrap();
    let leaf = |value| serde_json::from_value::<LeafContent>(value).unwrap();
    let expected = [
        leaf(json!({"type": "text", "text": "Compare both"})),
        leaf(json!({
            "type": "resource_link", "uri": "file:///w/a.md", "name": "a.md", "title": "Notes",
            "description": "Review notes", "mimeType": "text/markdown", "size": 12,
        })),
        leaf(json!({"type": "resource_link", "uri": "file:///w/b.md", "name": "b.md"})),
        leaf(json!({"type": "text", "text": "."})),
    ];
    assert_eq!(parsed.content, expected);
    assert_eq!(
        parsed.text,
        "Compare both [Notes](file:///w/a.md) [b.md](file:///w/b.md)."
    );
}

#[test]
fn a_malformed_or_unsupported_prompt_is_invalid_params() {
    let long = "k".repeat(256);
    let memory = "m".repeat(TURN_CONTEXT_MAX_BYTES + 1);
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
            "link title not a string",
            json!([link("a.md", json!({"title": 7}))]),
            json!({}),
            "\"title\" must be a string",
        ),
        (
            "link size negative",
            json!([link("a.md", json!({"size": -1}))]),
            json!({}),
            "\"size\" must be a non-negative integer",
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
            "oversized turn context",
            json!([text("a")]),
            json!({"_meta": {"_mainframe.dev": {"turnContext": {"globalMemory": memory}}}}),
            "turnContext must be at most",
        ),
        (
            "reference with a path",
            json!([text("a")]),
            json!({"_meta": {"_mainframe.dev": {"turnContext": {"fileReference": {"name": "docs/brief.md", "text": "Hi"}}}}}),
            "bare file name",
        ),
        (
            "oversized reference",
            json!([text("a")]),
            json!({"_meta": {"_mainframe.dev": {"turnContext": {"fileReference": {"name": "brief.md", "text": "x".repeat(FILE_REFERENCE_MAX_BYTES + 1)}}}}}),
            "at most 131072 bytes",
        ),
        (
            "binary reference",
            json!([text("a")]),
            json!({"_meta": {"_mainframe.dev": {"turnContext": {"fileReference": {"name": "a.bin", "text": "a\u{0}b"}}}}}),
            "text file",
        ),
        (
            "knowledge not a list",
            json!([text("a")]),
            json!({"_meta": {"_mainframe.dev": {"turnContext": {"projectKnowledge": "navy"}}}}),
            "_mainframe.dev",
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
            "_meta": {"_mainframe.dev": {
                "delivery": "steer_only",
                "attachmentIds": ["a1"],
                "turnContext": {"projectKnowledge": ["Use navy."]},
            }, "other.dev/x": 1},
        }),
    ))
    .unwrap();
    assert_eq!(parsed.idempotency_key.as_deref(), Some(key.as_str()));
    assert_eq!(parsed.send.delivery, Some(PromptDelivery::SteerOnly));
    let context = parsed.send.turn_context.unwrap();
    assert_eq!(
        context.project_knowledge,
        Some(vec!["Use navy.".to_owned()])
    );

    let plain = parse_prompt(params(
        json!([text("a")]),
        json!({"idempotencyKey": null, "_meta": {"_mainframe.dev": null}}),
    ))
    .unwrap();
    assert_eq!((plain.idempotency_key, plain.send.delivery), (None, None));
    assert_eq!(plain.send.turn_context, None);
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
