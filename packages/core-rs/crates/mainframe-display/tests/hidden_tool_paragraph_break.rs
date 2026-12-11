//! A dropped hidden tool call leaves exactly one blank line between the texts
//! around it, never doubling a break the texts already carry.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_display::display_helpers::apply_tool_grouping;
use mainframe_types::display::{DisplayContent, ToolCategories};
use serde_json::{Value, json};

fn run(input: Vec<Value>) -> Value {
    let categories: ToolCategories = serde_json::from_value(json!({
        "explore": [], "hidden": ["HiddenTool"], "progress": ["TaskCreate"], "subagent": ["Task"],
    }))
    .unwrap();
    let content: Vec<DisplayContent> = serde_json::from_value(Value::Array(input)).unwrap();
    serde_json::to_value(apply_tool_grouping(content, &categories)).unwrap()
}

fn text(t: &str, parent: Option<&str>) -> Value {
    let mut v = json!({ "type": "text", "text": t });
    if let Some(parent) = parent {
        v["parentToolUseId"] = json!(parent);
    }
    v
}

fn call(id: &str, name: &str, category: &str, parent: Option<&str>) -> Value {
    let mut v =
        json!({ "type": "tool_call", "id": id, "name": name, "input": {}, "category": category });
    if let Some(parent) = parent {
        v["parentToolUseId"] = json!(parent);
    }
    v
}

fn hidden(id: &str, parent: Option<&str>) -> Value {
    call(id, "HiddenTool", "hidden", parent)
}

#[test]
fn the_break_tops_up_existing_newlines_to_one_blank_line() {
    let cases = [
        (
            "a blank line on the tail is not doubled",
            "first\n\n",
            "second",
            "second",
        ),
        (
            "excess tail newlines add nothing",
            "first\n\n\n",
            "second",
            "second",
        ),
        (
            "one trailing newline is topped up",
            "first\n",
            "second",
            "\nsecond",
        ),
        (
            "one leading newline is topped up",
            "first",
            "\nsecond",
            "\n\nsecond",
        ),
        (
            "a leading blank line is not doubled",
            "first",
            "\n\nsecond",
            "\n\nsecond",
        ),
        (
            "excess leading newlines add nothing",
            "first",
            "\n\n\nsecond",
            "\n\n\nsecond",
        ),
        (
            "one newline on each side is enough",
            "first\n",
            "\nsecond",
            "\nsecond",
        ),
    ];
    for (name, first, second, expected) in cases {
        let input = vec![text(first, None), hidden("h1", None), text(second, None)];
        let expected = json!([text(first, None), text(expected, None)]);
        assert_eq!(run(input), expected, "{name}");
    }
}

#[test]
fn the_break_applies_only_between_same_parent_texts() {
    let t = |s: &str| text(s, None);
    let image = json!({ "type": "image", "mediaType": "image/png", "data": "aW1n" });
    let progress = json!({ "type": "task_progress", "items": [
        { "id": "p1", "name": "TaskCreate", "input": {}, "category": "progress" },
    ] });
    let cases = [
        (
            "two hidden calls in a row produce one boundary",
            vec![
                t("first"),
                hidden("h1", None),
                hidden("h2", None),
                t("second"),
            ],
            vec![t("first"), t("\n\nsecond")],
        ),
        (
            "a leading hidden call with no tail text adds no separator",
            vec![hidden("h1", None), t("second")],
            vec![t("second")],
        ),
        (
            "a trailing hidden call with no following text adds no separator",
            vec![t("first"), hidden("h1", None)],
            vec![t("first")],
        ),
        (
            "an image between the hidden call and the text clears the boundary",
            vec![t("first"), hidden("h1", None), image.clone(), t("second")],
            vec![t("first"), image, t("second")],
        ),
        (
            "a spliced progress entry between the texts suppresses the break",
            vec![
                t("first"),
                call("p1", "TaskCreate", "progress", None),
                hidden("h1", None),
                t("second"),
            ],
            vec![t("first"), progress, t("second")],
        ),
        (
            "a hidden call from a different parent adds no break",
            vec![t("first"), hidden("h1", Some("sub1")), t("second")],
            vec![t("first"), t("second")],
        ),
    ];
    for (name, input, expected) in cases {
        assert_eq!(run(input), Value::Array(expected), "{name}");
    }
}

#[test]
fn a_subagent_break_survives_nesting_into_its_task_group() {
    let input = vec![
        call("t1", "Task", "subagent", None),
        text("first", Some("t1")),
        hidden("h1", Some("t1")),
        text("second", Some("t1")),
    ];
    let calls = vec![text("first", Some("t1")), text("\n\nsecond", Some("t1"))];
    assert_eq!(
        run(input),
        json!([{ "type": "task_group", "agentId": "t1", "taskArgs": {}, "calls": calls }])
    );
}
