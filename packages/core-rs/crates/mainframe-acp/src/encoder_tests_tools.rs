//! Tool calls: the result shapes their content takes, and the groups,
//! sub-agents and progress lists that flatten into them.

use super::*;

/// The one item a settled `name` call encodes to.
fn settled(name: &str, input: Value, result: Value) -> Value {
    let call = json!({"type": "tool_call", "id": "t", "name": name, "input": input,
        "category": "default", "result": result});
    encoded("assistant", json!([call]), Value::Null).remove(0)
}

fn content(text: &str, extra: Value) -> Value {
    let block = meta(json!({"type": "text", "text": text}), extra);
    json!({"type": "content", "content": block})
}

#[test]
fn a_result_sets_the_status_and_the_content_after_its_text() {
    let edited = json!([{"oldStart": 1, "oldLines": 1, "newStart": 1, "newLines": 1,
        "lines": ["-false", "+true"]}]);
    let created = json!([{"oldStart": 0, "oldLines": 0, "newStart": 1, "newLines": 1,
        "lines": ["+const a = 1"]}]);
    let image = |kind: &str, data: &str| json!({"mediaType": kind, "data": data});
    let drawn = |kind: &str, data: &str| json!({"type": "content", "content": {"type": "image", "mimeType": kind, "data": data}});
    let answers = json!([{"question": "Which db?", "answer": ["sqlite"]}]);
    for (case, name, input, result, status, expected) in [
        (
            "a plain result",
            "Bash",
            json!({"command": "ls"}),
            json!({"content": "ok", "isError": false}),
            "completed",
            json!([content("ok", Value::Null)]),
        ),
        (
            "a failure",
            "Bash",
            json!({}),
            json!({"content": "", "isError": true}),
            "failed",
            json!([content("", Value::Null)]),
        ),
        (
            "a truncated result",
            "Bash",
            json!({}),
            json!({"content": "head…tail", "isError": false, "truncated": true, "fullBytes": 145_728}),
            "completed",
            json!([content(
                "head…tail",
                json!({"_meta": {"_mainframe.dev": {"truncated": true, "fullBytes": 145_728}}})
            )]),
        ),
        (
            "an answered question",
            "AskUserQuestion",
            json!({}),
            json!({"content": "Which db?: sqlite", "isError": false, "askUserQuestion": answers}),
            "completed",
            json!([content(
                "Which db?: sqlite",
                json!({"_meta": {"_mainframe.dev": {"askUserQuestion": answers}}})
            )]),
        ),
        (
            "images, in order",
            "Read",
            json!({}),
            json!({"content": "", "isError": false,
                "images": [image("image/png", "AAAA"), image("image/jpeg", "BBBB")]}),
            "completed",
            json!([
                content("", Value::Null),
                drawn("image/png", "AAAA"),
                drawn("image/jpeg", "BBBB")
            ]),
        ),
        (
            "an edit",
            "Edit",
            json!({"file_path": "/w/config.json"}),
            json!({"content": "Applied", "isError": false, "structuredPatch": edited,
                "originalFile": "false", "modifiedFile": "true"}),
            "completed",
            json!([content("Applied", Value::Null), {
                "type": "diff",
                "changes": [{"operation": "modify", "path": "/w/config.json", "fileType": "text"}],
                "patch": {"format": "git_patch", "text": "diff --git /w/config.json /w/config.json\n\
                    --- /w/config.json\n+++ /w/config.json\n@@ -1,1 +1,1 @@\n-false\n+true\n"},
                "_meta": {"_mainframe.dev": {"structuredPatch": edited,
                    "originalFile": "false", "modifiedFile": "true"}}
            }]),
        ),
        (
            "an edit whose original file is unknown",
            "Edit",
            json!({"file_path": "/w/config.json"}),
            json!({"content": "Applied", "isError": false, "structuredPatch": edited}),
            "completed",
            json!([content("Applied", Value::Null), {
                "type": "diff",
                "changes": [{"operation": "modify", "path": "/w/config.json", "fileType": "text"}],
                "patch": {"format": "git_patch", "text": "diff --git /w/config.json /w/config.json\n\
                    --- /w/config.json\n+++ /w/config.json\n@@ -1,1 +1,1 @@\n-false\n+true\n"},
                "_meta": {"_mainframe.dev": {"structuredPatch": edited}}
            }]),
        ),
        (
            "a write with no file before it",
            "Write",
            json!({"file_path": "/w/new.ts"}),
            json!({"content": "OK", "isError": false, "structuredPatch": created}),
            "completed",
            json!([content("OK", Value::Null), {
                "type": "diff",
                "changes": [{"operation": "add", "path": "/w/new.ts", "fileType": "text"}],
                "patch": {"format": "git_patch", "text": "diff --git /w/new.ts /w/new.ts\n\
                    --- /dev/null\n+++ /w/new.ts\n@@ -0,0 +1,1 @@\n+const a = 1\n"},
                "_meta": {"_mainframe.dev": {"structuredPatch": created}}
            }]),
        ),
    ] {
        assert_eq!(
            settled(name, input.clone(), result),
            json!({"is": "ToolCall", "id": "tool:t", "title": name, "kind": "other",
                "status": status, "raw_input": input, "content": expected,
                "meta": {"containerId": "m", "sourceToolCallId": "t"}}),
            "{case}"
        );
    }
    let denied = settled(
        "Bash",
        json!({}),
        json!({"content": "no", "isError": true, "denied": true}),
    );
    assert_eq!(
        (&denied["status"], &denied["meta"]["toolDenied"]),
        (&json!("failed"), &json!(true)),
        "a refused call is failed, and says it never ran"
    );
}

#[test]
fn groups_sub_agents_and_progress_flatten_to_calls_that_name_their_place() {
    let timed = |mut call: Value, timing: Value| {
        call["timing"] = timing;
        call
    };
    let mut hidden = read("h");
    hidden["category"] = json!("hidden");
    let commands = json!({"commandActions": [{"type": "read", "command": "cat a", "name": "a",
        "path": "a"}], "reportedDurationMs": 1234});
    let mut command = read("c");
    command["commandExecution"] = commands.clone();
    let content = json!([
        {"type": "tool_group", "calls": [
            hidden, timed(read("a"), json!({"startedAt": 1000})), read("b")]},
        {"type": "task_group", "agentId": "p", "taskArgs": {"description": "Investigate flake"},
            "timing": {"startedAt": 1200, "completedAt": 1500},
            "calls": [
                text("Looking into it."),
                {"type": "tool_group", "calls": [command]},
                {"type": "task_progress", "items": [{"id": "g", "name": "TaskCreate", "input": {},
                    "category": "progress", "timing": {"startedAt": 1350}}]}
            ]}
    ]);
    let nested = |extra: Value| {
        meta(
            json!({"containerId": "p", "parentToolCallId": "tool:p"}),
            extra,
        )
    };
    assert_eq!(
        json!(encoded("assistant", content, Value::Null)),
        json!([
            // The first call drawn names the group.
            reading("a", json!({"groupId": "a", "toolCallTiming": {"startedAt": 1000}})),
            reading("b", json!({"groupId": "a"})),
            {"is": "ToolCall", "id": "tool:p", "title": "Investigate flake", "kind": "think",
                "status": "in_progress", "raw_input": {"description": "Investigate flake"},
                "content": [], "meta": {"containerId": "m", "sourceToolCallId": "p",
                    "subagent": true, "toolCallTiming": {"startedAt": 1200, "completedAt": 1500}}},
            message("message:0:task:p", "Agent", json!([text("Looking into it.")]), nested(json!({}))),
            reading("c", nested(json!({"groupId": "c", "commandExecution": commands}))),
            {"is": "ToolCall", "id": "tool:g", "title": "TaskCreate", "kind": "execute",
                "status": "in_progress", "raw_input": {}, "content": [],
                "meta": nested(json!({"sourceToolCallId": "g", "toolCallTiming": {"startedAt": 1350}}))},
        ])
    );
}
