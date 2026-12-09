//! Tool results survive `apply_tool_grouping` intact in every output shape.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_display::display_helpers::apply_tool_grouping;
use mainframe_types::display::{DisplayContent, ToolCategories};
use serde_json::{Value, json};

fn call(id: &str, name: &str, parent: Option<&str>) -> Value {
    json!({ "type": "tool_call", "id": id, "name": name, "input": {}, "category": "default",
        "result": full_result(id), "parentToolUseId": parent })
}

fn full_result(id: &str) -> Value {
    json!({
        "content": format!("{id}:unicode 🦀 {}", "x".repeat(32768)),
        "isError": true,
        "structuredPatch": [],
        "originalFile": "before",
        "modifiedFile": "after",
        "truncated": true,
        "fullBytes": 90000,
        "askUserQuestion": [{"question":"q","answer":["a"],"preview":"p","notes":"n"}],
        "images": [{"mediaType":"image/png","data":"aW1hZ2U="}]
    })
}

fn collect_results(value: &Value, found: &mut Vec<String>) {
    match value {
        Value::Array(values) => values.iter().for_each(|v| collect_results(v, found)),
        Value::Object(object) => {
            if let Some(actual) = object.get("result") {
                let id = object.get("id").or_else(|| object.get("agentId")).unwrap();
                let id = id.as_str().unwrap();
                assert_eq!(*actual, full_result(id), "result of {id}");
                found.push(id.to_owned());
            }
            object
                .iter()
                .filter(|(key, _)| *key != "result")
                .for_each(|(_, child)| collect_results(child, found));
        }
        _ => {}
    }
}

#[test]
fn grouping_preserves_complete_results_for_every_output_shape() {
    let categories: ToolCategories = serde_json::from_value(json!({
        "explore": ["Read"], "hidden": [], "progress": ["TaskCreate"], "subagent": ["Task"],
    }))
    .unwrap();
    let input = json!([
        call("read-a", "Read", None),
        call("read-b", "Read", None),
        call("task", "Task", None),
        call("child-a", "Read", Some("task")),
        call("child-b", "Read", Some("task")),
        call("child", "Bash", Some("task")),
        call("progress", "TaskCreate", None),
        call("ordinary", "Bash", None),
    ]);
    let content: Vec<DisplayContent> = serde_json::from_value(input).unwrap();
    let grouped = serde_json::to_value(apply_tool_grouping(content, &categories)).unwrap();
    let mut found = Vec::new();
    collect_results(&grouped, &mut found);
    found.sort();
    assert_eq!(
        found,
        [
            "child", "child-a", "child-b", "ordinary", "progress", "read-a", "read-b", "task"
        ]
    );
}
