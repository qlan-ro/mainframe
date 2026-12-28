//! What a container's content encodes to. Containers and expected items are
//! written as JSON; `wire` is the form every case compares.

#[path = "encoder_tests_delivery.rs"]
mod delivery;
#[path = "encoder_tests_sources.rs"]
mod sources;
#[path = "encoder_tests_tools.rs"]
mod tools;

use super::*;

const TIME: &str = "2026-08-28T00:00:00.000Z";

/// A container of chat `c`; its id is `m` unless a case says otherwise.
fn container(id: &str, kind: &str, content: Value, metadata: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": TIME,
        "content": content, "metadata": metadata,
    }))
    .unwrap()
}

fn encoded(kind: &str, content: Value, metadata: Value) -> Vec<Value> {
    wire(&encode_container(
        &container("m", kind, content, metadata),
        None,
    ))
}

/// Each item as JSON, its meta reduced to the `_mainframe.dev` fields other
/// than the container's timestamp.
fn wire(items: &[EncodedItem]) -> Vec<Value> {
    items
        .iter()
        .map(|item| {
            let Value::Object(tagged) = serde_json::to_value(item).unwrap() else {
                panic!("an externally tagged enum");
            };
            let (variant, mut body) = tagged.into_iter().next().unwrap();
            let mut meta = body["meta"][MAINFRAME_META_NAMESPACE].take();
            let time = meta.as_object_mut().unwrap().remove("timestamp");
            assert_eq!(time, Some(json!(TIME)), "{}", item.id());
            body["meta"] = meta;
            body["is"] = json!(variant);
            body
        })
        .collect()
}

fn text(text: &str) -> Value {
    json!({"type": "text", "text": text})
}

fn thinking(text: &str) -> Value {
    json!({"type": "thinking", "thinking": text})
}

/// A `Read` with no result yet.
fn read(id: &str) -> Value {
    json!({"type": "tool_call", "id": id, "name": "Read", "input": {}, "category": "explore"})
}

/// The expected message item `id` of container `m`, with `extra` meta.
fn message(id: &str, role: &str, blocks: Value, extra: Value) -> Value {
    json!({"is": "Message", "id": id, "role": role, "content": blocks,
        "meta": meta(json!({"containerId": "m"}), extra)})
}

fn said(segment: usize, words: &str, extra: Value) -> Value {
    let id = format!("message:{segment}:top:m");
    message(&id, "Agent", json!([text(words)]), extra)
}

fn thought(segment: usize, words: &str) -> Value {
    json!({"is": "Thought", "id": format!("thought:{segment}:top:m"), "content": [text(words)],
        "meta": {"containerId": "m"}})
}

/// The expected item of a pending [`read`] in container `m`.
fn reading(id: &str, extra: Value) -> Value {
    json!({"is": "ToolCall", "id": format!("tool:{id}"), "title": "Read", "kind": "search",
        "status": "in_progress", "raw_input": {}, "content": [],
        "meta": meta(json!({"containerId": "m", "sourceToolCallId": id}), extra)})
}

fn meta(mut base: Value, extra: Value) -> Value {
    if let Value::Object(extra) = extra {
        base.as_object_mut().unwrap().extend(extra);
    }
    base
}

#[test]
fn content_encodes_to_segments_in_source_order() {
    const NONE: Value = Value::Null;
    let image = json!({"type": "image", "mediaType": "image/png", "data": "iVBO"});
    let drawn = json!({"type": "image", "mimeType": "image/png", "data": "iVBO"});
    let compaction = json!({"type": "compaction"});
    let skill = json!({"skillName": "tdd", "path": "/skills/tdd", "content": "red first"});
    let skill_leaf = meta(json!({"type": "skill_loaded"}), skill.clone());
    let hidden = json!({"type": "tool_call", "id": "h", "name": "TodoWrite", "input": {},
        "category": "hidden", "result": {"content": "ok", "isError": false}});
    let idle = json!({"origin": "idle", "requestId": "run", "sessionGeneration": "s",
        "vendorId": "boundary", "beforeTokens": 22000});
    let switch = json!({"segmentId": "seg_1", "kind": "provider_switch",
        "fromAdapterId": "claude", "toAdapterId": "codex",
        "fromAdapterName": "Claude", "toAdapterName": "Codex",
        "toModel": null, "resumed": false,
        "previous": {"adapterId": "", "model": null, "turnCount": 0, "totalCost": 0.0,
            "totalTokensInput": 0, "totalTokensOutput": 0},
        "handoff": {"id": "ho_1", "strategy": "full", "status": "delivered",
            "itemCount": 4, "omittedCount": 1, "fellBackToFresh": false}});
    let error = json!({"kind": "error"});
    for (case, kind, content, expected) in [
        (
            "text coalesces up to an image and starts again after it",
            "user",
            json!([
                text("What does "),
                text("this show?"),
                image,
                text("Thanks.")
            ]),
            json!([message(
                "message:0:top:m",
                "User",
                json!([text("What does this show?"), drawn, text("Thanks.")]),
                NONE
            )]),
        ),
        (
            "an image alone",
            "user",
            json!([image]),
            json!([message("message:0:top:m", "User", json!([drawn]), NONE)]),
        ),
        ("nothing", "user", json!([]), json!([])),
        (
            "each call splits the text around it",
            "assistant",
            json!([text("a"), read("1"), text("b"), read("2"), text("c")]),
            json!([
                said(0, "a", NONE),
                reading("1", NONE),
                said(1, "b", NONE),
                reading("2", NONE),
                said(2, "c", NONE)
            ]),
        ),
        (
            "a hidden call is not encoded and splits nothing",
            "assistant",
            json!([text("first "), hidden, text("second")]),
            json!([said(0, "first second", NONE)]),
        ),
        (
            "thinking splits text",
            "assistant",
            json!([text("a"), thinking("hmm"), text("b")]),
            json!([said(0, "a", NONE), thought(0, "hmm"), said(1, "b", NONE)]),
        ),
        (
            "text splits thinking",
            "assistant",
            json!([thinking("first"), text("mid"), thinking("second")]),
            json!([
                thought(0, "first"),
                said(0, "mid", NONE),
                thought(1, "second")
            ]),
        ),
        (
            "a compaction rides the open segment",
            "assistant",
            json!([text("done"), read("1"), compaction]),
            json!([
                said(0, "done", json!({"isCompacted": true})),
                reading("1", NONE)
            ]),
        ),
        (
            "a skill load rides the open segment",
            "assistant",
            json!([text("done"), read("1"), skill_leaf]),
            json!([
                said(0, "done", json!({"skillLoaded": skill})),
                reading("1", NONE)
            ]),
        ),
        (
            "markers alone share one item with no text",
            "system",
            json!([skill_leaf, compaction]),
            json!([message(
                "message:0:top:m",
                "Agent",
                json!([]),
                json!({"kind": "system", "skillLoaded": skill, "isCompacted": true})
            )]),
        ),
        (
            "an error opens a segment and only that segment names it",
            "error",
            json!([text("so "), read("1"), {"type": "error", "message": "boom"}]),
            json!([
                said(0, "so ", error.clone()),
                reading("1", error),
                said(1, "boom", json!({"kind": "error", "errorText": "boom"}))
            ]),
        ),
        (
            "an idle compaction is an item of its own, under the provider's id",
            "assistant",
            json!([text("before"), {"type": "compaction", "compaction": idle}, text("after")]),
            json!([
                said(0, "before", NONE),
                message(
                    "boundary",
                    "Agent",
                    json!([]),
                    json!({"containerId": "boundary", "kind": "system", "isCompacted": true,
                        "compaction": idle, "actionable": false})
                ),
                said(1, "after", NONE)
            ]),
        ),
        (
            "a provider switch also says its label, for clients with no divider",
            "system",
            json!([{"type": "provider_switch", "marker": switch}]),
            json!([said(
                0,
                "Switched to Codex · it has the conversation so far, with 1 item left out",
                json!({"kind": "system", "providerSwitch": switch})
            )]),
        ),
        (
            "native ids that look like ours, and an agent named as its container",
            "assistant",
            json!([
                read("message:0:top:m"),
                text("first"),
                {"type": "task_group", "agentId": "m", "taskArgs": {}, "calls": [text("nested")]},
                text("last")
            ]),
            json!([
                reading("message:0:top:m", NONE),
                said(0, "first", NONE),
                {"is": "ToolCall", "id": "tool:m", "title": "Subagent task", "kind": "think",
                    "status": "in_progress", "raw_input": {}, "content": [],
                    "meta": {"containerId": "m", "sourceToolCallId": "m", "subagent": true}},
                message(
                    "message:0:task:m",
                    "Agent",
                    json!([text("nested")]),
                    json!({"parentToolCallId": "tool:m"})
                ),
                said(1, "last", NONE)
            ]),
        ),
    ] {
        assert_eq!(json!(encoded(kind, content, NONE)), expected, "{case}");
    }
}

#[test]
fn container_metadata_rides_every_item_and_attachments_alone_make_one() {
    let cost = json!({"cost_usd": 0.42});
    let both = json!({ "messageMeta": cost });
    assert_eq!(
        encoded("assistant", json!([text("done"), read("1")]), cost),
        [said(0, "done", both.clone()), reading("1", both)]
    );
    let files = json!([{"name": "notes.txt"}]);
    for key in ["attachments", "attachedFiles"] {
        let metadata = json!({ key: files });
        let expected = message(
            "message:0:top:m",
            "User",
            json!([]),
            json!({ "messageMeta": metadata }),
        );
        assert_eq!(encoded("user", json!([]), metadata), [expected], "{key}");
        assert!(encoded("user", json!([]), json!({ key: [] })).is_empty());
    }
}
