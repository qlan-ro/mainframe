//! `presentationSources`: which spans of an item each provider record wrote.

use super::*;

/// The record `name`, shown at `path` under the sub-agent `parent`.
fn record(name: &str, parent: Option<&str>) -> Value {
    let mut presentation = json!({"version": 1, "provider": "codex", "turnId": "thread/turn",
        "state": "completed", "finalEligible": true});
    if let Some(parent) = parent {
        presentation["parentToolUseId"] = json!(parent);
    }
    json!({"sourceMessageId": name, "sourceBlockIndex": 0, "streaming": false,
        "presentation": presentation})
}

fn span(record: &Value, start: usize, end: usize) -> Value {
    let target =
        json!({"type": "text", "contentBlockIndex": 0, "startUtf16": start, "endUtf16": end});
    meta(record.clone(), json!({ "target": target }))
}

fn whole(record: &Value) -> Value {
    let target = json!({"type": "block", "contentBlockIndex": 0});
    meta(record.clone(), json!({ "target": target }))
}

#[test]
fn each_item_names_the_records_it_came_from_and_nothing_else_changes() {
    let (a, b, c) = (record("a", None), record("b", None), record("c", None));
    let child = record("child", Some("task"));
    let agent = json!({"type": "task_group", "agentId": "task", "taskArgs": {},
        "calls": [text("Child 🦀")]});
    let none = Value::Null;
    for (case, content, sources, expected) in [
        (
            "records that share a text block, measured in UTF-16",
            json!([text("🦀\n\n"), text("Answer e\u{301}")]),
            vec![(&a, vec![0]), (&b, vec![1])],
            json!([[span(&a, 0, 4), span(&b, 4, 13)]]),
        ),
        (
            "text and calls in turn",
            json!([text("one"), read("1"), text("two")]),
            vec![(&a, vec![0]), (&b, vec![1]), (&c, vec![2])],
            json!([[span(&a, 0, 3)], [whole(&b)], [span(&c, 0, 3)]]),
        ),
        (
            "two records for one block: neither is trusted",
            json!([text("visible 🦀")]),
            vec![(&a, vec![0]), (&b, vec![0])],
            json!([none]),
        ),
        (
            "a sub-agent's record that names its card",
            json!([agent]),
            vec![(&child, vec![0, 0])],
            json!([none, [span(&child, 0, 8)]]),
        ),
        (
            "a sub-agent's record that does not",
            json!([agent]),
            vec![(&a, vec![0, 0])],
            json!([none, none]),
        ),
    ] {
        let plain = encoded("assistant", content.clone(), Value::Null);
        let sources: Vec<Value> = sources
            .into_iter()
            .map(|(record, path)| meta(record.clone(), json!({ "path": path })))
            .collect();
        let metadata = json!({"presentationSources": {"version": 1, "sources": sources}});
        let mut items = encoded("assistant", content, metadata);
        let named: Vec<Value> = items
            .iter_mut()
            .map(|item| {
                let sources = item["meta"]
                    .as_object_mut()
                    .unwrap()
                    .remove("presentationSources");
                sources.map_or(Value::Null, |mut sources| sources["sources"].take())
            })
            .collect();
        assert_eq!(json!(named), expected, "{case}");
        assert_eq!(items, plain, "{case}");
    }
}
