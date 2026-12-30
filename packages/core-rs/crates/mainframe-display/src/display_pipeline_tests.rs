use super::*;
use serde_json::{Value, json};

fn txt(t: &str) -> Value {
    json!({ "type": "text", "text": t })
}

fn tu(id: &str, name: &str, input: Value) -> Value {
    json!({ "type": "tool_use", "id": id, "name": name, "input": input })
}

fn tr(tool_use_id: &str, content: &str) -> Value {
    json!({ "type": "tool_result", "toolUseId": tool_use_id, "content": content, "isError": false })
}

fn image(data: &str) -> Value {
    json!({ "type": "image", "mediaType": "image/png", "data": data })
}

/// `(type, content, overrides)`; ids and timestamps are assigned in order.
type Raw = (&'static str, Vec<Value>, Value);

fn raw_messages(raws: Vec<Raw>) -> Vec<ChatMessage> {
    let mut messages = Vec::new();
    for (index, (kind, content, overrides)) in raws.into_iter().enumerate() {
        let mut obj = json!({
            "id": format!("msg-{index}"), "chatId": "chat-1", "type": kind, "content": content,
            "timestamp": format!("2026-01-01T00:00:{index:02}.000Z"),
        });
        for (key, value) in overrides.as_object().unwrap() {
            obj[key] = value.clone();
        }
        messages.push(serde_json::from_value(obj).unwrap());
    }
    messages
}

/// Type, content and metadata of each display message.
fn view(display: &[DisplayMessage]) -> Value {
    let mut out = serde_json::to_value(display).unwrap();
    for message in out.as_array_mut().unwrap() {
        let message = message.as_object_mut().unwrap();
        message.retain(|key, _| matches!(key.as_str(), "type" | "content" | "metadata"));
    }
    out
}

fn tool_call(id: &str, name: &str, input: Value, category: &str, result: Option<&str>) -> Value {
    let mut call = json!({ "type": "tool_call", "id": id, "name": name, "input": input, "category": category });
    if let Some(content) = result {
        call["result"] = json!({ "content": content, "isError": false });
    }
    call
}

fn attached(id: &str, size: u32) -> String {
    format!(
        "<attached_file_path name=\"paste.txt\" path=\"/attachments/chat/files/{id}-paste.txt\" media_type=\"application/vnd.mainframe.pasted-text\" size_bytes={size} />"
    )
}

fn attached_meta(id: &str, size: u32) -> Value {
    json!({ "id": id, "kind": "file", "name": "paste.txt", "mediaType": "application/vnd.mainframe.pasted-text", "sizeBytes": size })
}

fn conversation_cases() -> Vec<(&'static str, Vec<Raw>, Value)> {
    let none = || json!({});
    let (a, b) = ("a".repeat(21), "b".repeat(21));
    vec![
        (
            "user text stays; consecutive assistant records merge into one turn",
            vec![
                ("user", vec![txt("hello"), image("u64")], none()),
                ("assistant", vec![txt("part 1")], none()),
                ("assistant", vec![txt("part 2")], none()),
            ],
            json!([
                { "type": "user", "content": [txt("hello"), image("u64")] },
                { "type": "assistant", "content": [txt("part 1"), txt("part 2")] },
            ]),
        ),
        (
            "tool_use gets its result, duplicate tool ids collapse, thinking and images pass",
            vec![
                (
                    "assistant",
                    vec![
                        json!({ "type": "thinking", "thinking": "let me think..." }),
                        txt("Let me check"),
                        tu("tu1", "Bash", json!({ "command": "ls" })),
                        tu("tu1", "Bash", json!({ "command": "ls" })),
                        tu("tu2", "Read", json!({ "file": "/a.ts" })),
                        image("a64"),
                    ],
                    none(),
                ),
                ("tool_result", vec![tr("tu1", "file.ts\nindex.ts")], none()),
            ],
            json!([{ "type": "assistant", "content": [
                { "type": "thinking", "thinking": "let me think..." },
                txt("Let me check"),
                tool_call("tu1", "Bash", json!({ "command": "ls" }), "default", Some("file.ts\nindex.ts")),
                tool_call("tu2", "Read", json!({ "file": "/a.ts" }), "default", None),
                image("a64"),
            ] }]),
        ),
        (
            "internal commands, bare command names, interrupts and orphan results are hidden",
            vec![
                (
                    "user",
                    vec![txt(
                        "<mainframe-command type=\"status\">check</mainframe-command>",
                    )],
                    none(),
                ),
                (
                    "user",
                    vec![txt("<command-name>do-thing</command-name>")],
                    json!({ "metadata": { "foo": 1 } }),
                ),
                (
                    "user",
                    vec![txt("fix the bug"), txt("[Request interrupted by user]")],
                    none(),
                ),
                ("tool_result", vec![tr("tu9", "orphan result")], none()),
                ("assistant", vec![txt("response")], none()),
            ],
            json!([
                { "type": "user", "content": [txt("fix the bug")] },
                { "type": "assistant", "content": [txt("response")] },
            ]),
        ),
        (
            "user-typed slash skills render as a bubble, with args and files",
            vec![
                (
                    "user",
                    vec![txt(
                        "<command-message>systematic-debugging</command-message>\n<command-name>/systematic-debugging</command-name>",
                    )],
                    none(),
                ),
                ("assistant", vec![txt("response")], none()),
                (
                    "user",
                    vec![txt(
                        "<command-message>w:s</command-message>\n<command-name>/w:s</command-name>\n<command-args>how are you <attached_file_path name=\"foo.ts\"/></command-args>",
                    )],
                    none(),
                ),
            ],
            json!([
                { "type": "user", "content": [txt("/systematic-debugging")], "metadata": {
                    "cleanText": "", "command": { "name": "systematic-debugging", "userText": "" },
                } },
                { "type": "assistant", "content": [txt("response")] },
                { "type": "user", "content": [txt("/w:s how are you")], "metadata": {
                    "cleanText": "how are you", "command": { "name": "w:s", "userText": "how are you" }, "attachedFiles": [{ "name": "foo.ts" }],
                } },
            ]),
        ),
        (
            "system, error and permission messages pass through; duplicate ids drop",
            vec![
                ("user", vec![txt("hello")], none()),
                (
                    "system",
                    vec![txt("[compact_boundary]")],
                    json!({ "id": "dup-id" }),
                ),
                ("user", vec![txt("more")], none()),
                (
                    "system",
                    vec![txt("[compact_boundary]")],
                    json!({ "id": "dup-id" }),
                ),
                (
                    "error",
                    vec![json!({ "type": "error", "message": "something broke" })],
                    none(),
                ),
                (
                    "permission",
                    vec![json!({ "type": "permission_request", "request": {
                    "requestId": "req_1", "toolName": "Bash", "toolUseId": "tu_1",
                    "input": { "command": "ls" }, "suggestions": [],
                } })],
                    none(),
                ),
            ],
            json!([
                { "type": "user", "content": [txt("hello")] },
                { "type": "system", "content": [txt("[compact_boundary]")] },
                { "type": "user", "content": [txt("more")] },
                { "type": "error", "content": [{ "type": "error", "message": "something broke" }] },
                { "type": "permission", "content": [{ "type": "permission_request", "request": {
                    "requestId": "req_1", "toolName": "Bash", "toolUseId": "tu_1",
                    "input": { "command": "ls" }, "suggestions": [],
                } }] },
            ]),
        ),
        (
            "merged records keep nested subagent facts and the turn duration",
            vec![
                ("assistant", vec![txt("Starting")], none()),
                (
                    "assistant",
                    vec![tu("nested", "Agent", json!({}))],
                    json!({ "metadata": { "subagentFacts": { "nested": { "status": "completed" } } } }),
                ),
                (
                    "system",
                    vec![],
                    json!({ "metadata": { "turnDurationMs": 1234 } }),
                ),
            ],
            json!([{ "type": "assistant",
                "content": [txt("Starting"), tool_call("nested", "Agent", json!({}), "default", None)],
                "metadata": { "subagentFacts": { "nested": { "status": "completed" } }, "turnDurationMs": 1234 },
            }]),
        ),
        (
            "attachment tags become attachedFiles; same-name pastes keep their own ids",
            vec![
                (
                    "user",
                    vec![txt("check this <attached_file_path name=\"foo.ts\"/>")],
                    none(),
                ),
                ("assistant", vec![txt("ok")], none()),
                (
                    "user",
                    vec![txt(&format!(
                        "{}\n{}",
                        attached(&a, 601),
                        attached(&b, 602)
                    ))],
                    none(),
                ),
            ],
            json!([
                { "type": "user", "content": [txt("check this")], "metadata": { "attachedFiles": [{ "name": "foo.ts" }] } },
                { "type": "assistant", "content": [txt("ok")] },
                { "type": "user", "content": [], "metadata": { "attachedFiles": [attached_meta(&a, 601), attached_meta(&b, 602)] } },
            ]),
        ),
        (
            "an attachment-only user turn renders with empty content",
            vec![(
                "user",
                vec![],
                json!({ "metadata": { "attachments": [{ "name": "notes.txt", "kind": "file" }] } }),
            )],
            json!([{ "type": "user", "content": [], "metadata": { "attachments": [{ "name": "notes.txt", "kind": "file" }] } }]),
        ),
    ]
}

#[test]
fn prepare_messages_for_client_cases() {
    for (name, raws, expected) in conversation_cases() {
        let display = prepare_messages_for_client(&raw_messages(raws), None);
        assert_eq!(view(&display), expected, "{name}");
    }
}

#[test]
fn categories_mark_and_group_explore_tools_with_their_results() {
    let categories: ToolCategories = serde_json::from_value(json!({
        "explore": ["Read", "Glob", "Grep"], "hidden": [], "progress": [], "subagent": [],
    }))
    .unwrap();
    let raw = raw_messages(vec![
        (
            "assistant",
            vec![
                tu("tu1", "Read", json!({ "file": "/a.ts" })),
                tu("tu2", "Grep", json!({ "pattern": "foo" })),
            ],
            json!({}),
        ),
        (
            "tool_result",
            vec![tr("tu1", "a-content"), tr("tu2", "grep-result")],
            json!({}),
        ),
    ]);
    let display = prepare_messages_for_client(&raw, Some(&categories));
    assert_eq!(
        view(&display),
        json!([{ "type": "assistant", "content": [{ "type": "tool_group", "calls": [
            tool_call("tu1", "Read", json!({ "file": "/a.ts" }), "explore", Some("a-content")),
            tool_call("tu2", "Grep", json!({ "pattern": "foo" }), "explore", Some("grep-result")),
        ] }] }])
    );
}
