//! The public `apply_tool_grouping` contract: positional interleaving, the
//! two-call grouping threshold, progress accumulation, task-group nesting and
//! hidden suppression. Each case compares the whole serialized output.
#![allow(
    clippy::too_many_lines,
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_display::display_helpers::apply_tool_grouping;
use mainframe_types::display::{DisplayContent, ToolCategories};
use serde_json::{Value, json};

// TodoWrite is in BOTH hidden and progress (mirrors ClaudeAdapter's V2 task
// tools) — pins that progress takes precedence over hidden.
fn cat() -> ToolCategories {
    serde_json::from_value(json!({
        "explore": ["Read", "Grep", "Glob", "LS"],
        "hidden": ["HiddenTool", "TodoWrite", "AskUserQuestion"],
        "progress": ["TodoWrite"],
        "subagent": ["Task", "Agent"],
    }))
    .unwrap()
}

fn run(input: Value) -> Value {
    let content: Vec<DisplayContent> = serde_json::from_value(input).unwrap();
    serde_json::to_value(apply_tool_grouping(content, &cat())).unwrap()
}

fn text(t: &str) -> Value {
    json!({ "type": "text", "text": t })
}

fn thinking(t: &str, parent: Option<&str>) -> Value {
    let mut v = json!({ "type": "thinking", "thinking": t });
    if let Some(parent) = parent {
        v["parentToolUseId"] = json!(parent);
    }
    v
}

/// A tool call whose input is unique per id, so whole-value comparison also
/// proves args survive grouping.
fn call(id: &str, name: &str, category: &str) -> Value {
    json!({ "type": "tool_call", "id": id, "name": name, "input": { "for": id }, "category": category })
}

fn child(id: &str, name: &str, category: &str, parent: &str) -> Value {
    let mut v = call(id, name, category);
    v["parentToolUseId"] = json!(parent);
    v
}

fn group(calls: Vec<Value>) -> Value {
    json!({ "type": "tool_group", "calls": calls })
}

/// Progress items serialize without the tool-call `type` and parent tags.
fn progress(mut items: Vec<Value>) -> Value {
    for item in &mut items {
        let item = item.as_object_mut().unwrap();
        item.remove("type");
        item.remove("parentToolUseId");
    }
    json!({ "type": "task_progress", "items": items })
}

fn task(id: &str, calls: Vec<Value>) -> Value {
    json!({ "type": "task_group", "agentId": id, "taskArgs": { "for": id }, "calls": calls })
}

fn cases() -> Vec<(&'static str, Vec<Value>, Vec<Value>)> {
    let read = |id: &str| call(id, "Read", "explore");
    let todo = |id: &str| call(id, "TodoWrite", "progress");
    let same_input = |mut v: Value, key: &str| {
        v[key] = json!({ "description": "same" });
        v
    };
    vec![
        (
            "a lone explore between items stays in its slot",
            vec![
                text("first"),
                read("e1"),
                thinking("t", None),
                read("e2"),
                text("last"),
            ],
            vec![
                text("first"),
                read("e1"),
                thinking("t", None),
                read("e2"),
                text("last"),
            ],
        ),
        (
            "an explore pair groups, thinking and the lone explore after it stay",
            vec![read("e1"), read("e2"), thinking("t", None), read("e3")],
            vec![
                group(vec![read("e1"), read("e2")]),
                thinking("t", None),
                read("e3"),
            ],
        ),
        (
            "explore runs separated by a default call form their own groups",
            vec![
                read("e1"),
                read("e2"),
                read("e3"),
                call("w1", "Write", "default"),
                read("e4"),
                read("e5"),
            ],
            vec![
                group(vec![read("e1"), read("e2"), read("e3")]),
                call("w1", "Write", "default"),
                group(vec![read("e4"), read("e5")]),
            ],
        ),
        (
            "hidden and progress calls inside an explore run neither split it nor render",
            vec![
                text("start"),
                read("e1"),
                call("h1", "HiddenTool", "hidden"),
                todo("p1"),
                read("e2"),
                call("b1", "Bash", "default"),
                text("done"),
            ],
            vec![
                text("start"),
                progress(vec![todo("p1")]),
                group(vec![read("e1"), read("e2")]),
                call("b1", "Bash", "default"),
                text("done"),
            ],
        ),
        (
            "scattered progress calls accumulate at the first one's position",
            vec![
                text("before"),
                todo("p1"),
                read("e1"),
                todo("p2"),
                text("after"),
            ],
            vec![
                text("before"),
                progress(vec![todo("p1"), todo("p2")]),
                read("e1"),
                text("after"),
            ],
        ),
        (
            "task children nest with their own explore group and in-position thinking",
            vec![
                call("t1", "Task", "subagent"),
                thinking("first thought", Some("t1")),
                child("c1", "Read", "explore", "t1"),
                child("c2", "Grep", "explore", "t1"),
                thinking("child thought", Some("t1")),
                child("c3", "LS", "explore", "t1"),
            ],
            vec![task(
                "t1",
                vec![
                    thinking("first thought", Some("t1")),
                    group(vec![
                        child("c1", "Read", "explore", "t1"),
                        child("c2", "Grep", "explore", "t1"),
                    ]),
                    thinking("child thought", Some("t1")),
                    child("c3", "LS", "explore", "t1"),
                ],
            )],
        ),
        (
            // #507: a childless Task keeps its group so the live TaskCard renders early.
            "a subagent without children emits an empty task group",
            vec![call("t1", "Task", "subagent")],
            vec![task("t1", vec![])],
        ),
        (
            "a parent change ends an explore run; late children join; unknown parents drop",
            vec![
                call("t1", "Task", "subagent"),
                call("m1", "Bash", "default"),
                child("r1", "Read", "explore", "t1"),
                child("g1", "Grep", "explore", "t1"),
                call("g2", "Grep", "explore"),
                child("x1", "Bash", "default", "toolu_unknown"),
            ],
            vec![
                task(
                    "t1",
                    vec![group(vec![
                        child("r1", "Read", "explore", "t1"),
                        child("g1", "Grep", "explore", "t1"),
                    ])],
                ),
                call("m1", "Bash", "default"),
                call("g2", "Grep", "explore"),
            ],
        ),
        (
            "progress accumulates per parent, one tagged and one untagged",
            vec![
                call("t1", "Task", "subagent"),
                child("p1", "TodoWrite", "progress", "t1"),
                todo("p0"),
                child("p3", "TodoWrite", "progress", "t1"),
                todo("p2"),
            ],
            vec![
                task(
                    "t1",
                    vec![progress(vec![
                        child("p1", "TodoWrite", "progress", "t1"),
                        child("p3", "TodoWrite", "progress", "t1"),
                    ])],
                ),
                progress(vec![todo("p0"), todo("p2")]),
            ],
        ),
        (
            // #184: the unique tool-use id is the agentId even when inputs repeat.
            "parallel tasks keep their own children and a repeated task id renders once",
            vec![
                same_input(call("tA", "Agent", "subagent"), "input"),
                same_input(call("tB", "Agent", "subagent"), "input"),
                child("a1", "Bash", "default", "tA"),
                child("b1", "Bash", "default", "tB"),
                child("a2", "Read", "explore", "tA"),
                same_input(call("tA", "Agent", "subagent"), "input"),
            ],
            vec![
                same_input(
                    task(
                        "tA",
                        vec![
                            child("a1", "Bash", "default", "tA"),
                            child("a2", "Read", "explore", "tA"),
                        ],
                    ),
                    "taskArgs",
                ),
                same_input(
                    task("tB", vec![child("b1", "Bash", "default", "tB")]),
                    "taskArgs",
                ),
            ],
        ),
        (
            "an answered AskUserQuestion shows, nested too, and a pending one is hidden",
            vec![
                call("q1", "AskUserQuestion", "default"),
                call("q2", "AskUserQuestion", "hidden"),
                call("t1", "Task", "subagent"),
                child("q3", "AskUserQuestion", "default", "t1"),
            ],
            vec![
                call("q1", "AskUserQuestion", "default"),
                task("t1", vec![child("q3", "AskUserQuestion", "default", "t1")]),
            ],
        ),
        (
            "adjacent text with no hidden call is unmodified",
            vec![text("first"), text("second")],
            vec![text("first"), text("second")],
        ),
    ]
}

#[test]
fn apply_tool_grouping_cases() {
    for (name, input, expected) in cases() {
        assert_eq!(run(Value::Array(input)), Value::Array(expected), "{name}");
    }
}
