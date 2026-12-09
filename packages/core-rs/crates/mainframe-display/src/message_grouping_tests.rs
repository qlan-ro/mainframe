use super::*;
use mainframe_types::transcript_presentation::TURN_GROUP_KEY;
use serde_json::{Value, json};

fn msg(id: &str, kind: &str, content: Vec<Value>, metadata: Value) -> ChatMessage {
    serde_json::from_value(
        json!({ "id": id, "chatId": "c", "type": kind, "content": content,
        "timestamp": "t", "metadata": metadata }),
    )
    .unwrap()
}

fn text(t: &str) -> Value {
    json!({ "type": "text", "text": t })
}

fn tool_use(id: &str) -> Value {
    json!({ "type": "tool_use", "id": id, "name": "Bash", "input": {} })
}

fn results(ids: &[&str]) -> ChatMessage {
    let content = ids
        .iter()
        .map(|id| json!({ "type": "tool_result", "toolUseId": id, "content": "R", "isError": false }))
        .collect();
    msg("r", "tool_result", content, Value::Null)
}

/// An assistant record in prompt group `key` (`None` = unknown provenance).
fn keyed(id: &str, key: Option<&str>, content: Vec<Value>) -> ChatMessage {
    let metadata = key.map_or(Value::Null, |key| json!({ TURN_GROUP_KEY: key }));
    msg(id, "assistant", content, metadata)
}

fn provider_turn(id: &str, provider: &str, turn: &str, parent: Option<&str>) -> ChatMessage {
    let mut context = json!({ "version": 1, "provider": provider, "turnId": turn,
        "state": "completed", "finalEligible": false });
    if let Some(parent) = parent {
        context["parentToolUseId"] = json!(parent);
    }
    msg(
        id,
        "assistant",
        vec![text(id)],
        json!({ "transcriptPresentation": context }),
    )
}

/// Per group: its texts and its sorted tool-result ids.
fn shape(groups: Vec<GroupedMessage>) -> Vec<(Vec<String>, Vec<String>)> {
    groups
        .into_iter()
        .map(|group| {
            let content = serde_json::to_value(&group.base.content).unwrap();
            let texts = content.as_array().unwrap().iter();
            let texts = texts.filter_map(|block| block["text"].as_str().map(str::to_owned));
            let mut ids: Vec<String> = group.tool_results.into_keys().collect();
            ids.sort();
            (texts.collect(), ids)
        })
        .collect()
}

#[test]
fn groups_split_on_known_turn_boundaries() {
    let limit = "You've hit your session limit · resets 4:20pm";
    let g = |texts: &[&str], ids: &[&str]| -> (Vec<String>, Vec<String>) {
        let owned = |v: &[&str]| v.iter().map(|s| s.to_string()).collect();
        (owned(texts), owned(ids))
    };
    let cases = [
        (
            "distinct prompt groups never merge, even with identical text",
            vec![
                keyed("a1", Some("p1"), vec![text(limit)]),
                keyed("a2", Some("p2"), vec![text(limit)]),
                keyed("a3", Some("p3"), vec![text(limit)]),
            ],
            vec![g(&[limit], &[]), g(&[limit], &[]), g(&[limit], &[])],
        ),
        (
            "one prompt group keeps its tool cycle together",
            vec![
                keyed("a1", Some("p1"), vec![tool_use("tu_1")]),
                results(&["tu_1"]),
                keyed("a2", Some("p1"), vec![text("done")]),
                keyed("a3", Some("p2"), vec![text("next")]),
            ],
            vec![g(&["done"], &["tu_1"]), g(&["next"], &[])],
        ),
        (
            "unknown provenance joins its neighbours but not a new known group",
            vec![
                keyed("a1", Some("p1"), vec![text("one")]),
                keyed("a2", None, vec![text("two")]),
                keyed("a3", Some("p1"), vec![text("three")]),
                keyed("a4", None, vec![text("four")]),
                keyed("a5", Some("p2"), vec![text("five")]),
            ],
            vec![g(&["one", "two", "three", "four"], &[]), g(&["five"], &[])],
        ),
        (
            "codex turn ids split groups but child contexts do not",
            vec![
                provider_turn("t1", "codex", "[\"th\",\"turn-1\"]", None),
                provider_turn("child", "codex", "[\"child\",\"turn-9\"]", Some("tu_agent")),
                provider_turn("t1b", "codex", "[\"th\",\"turn-1\"]", None),
                provider_turn("t2", "codex", "[\"th\",\"turn-2\"]", None),
            ],
            vec![g(&["t1", "child", "t1b"], &[]), g(&["t2"], &[])],
        ),
        (
            "claude epochs split groups",
            vec![
                provider_turn("c1", "claude", "[\"s\",\"epoch-1\"]", None),
                provider_turn("c2", "claude", "[\"s\",\"epoch-2\"]", None),
            ],
            vec![g(&["c1"], &[]), g(&["c2"], &[])],
        ),
        (
            "late parallel results follow their tool owners; orphans go to the last",
            vec![
                keyed("a1", Some("p1"), vec![tool_use("t1")]),
                keyed("a2", Some("p2"), vec![tool_use("t2")]),
                results(&["t1", "t2", "orphan"]),
            ],
            vec![g(&[], &["t1"]), g(&[], &["orphan", "t2"])],
        ),
        (
            "a duplicate tool id keeps its first owner; unowned results stand alone",
            vec![
                ChatMessage {
                    id: "orphan".into(),
                    ..results(&["missing"])
                },
                keyed("first", Some("p1"), vec![tool_use("t")]),
                keyed("duplicate", Some("p2"), vec![tool_use("t")]),
                msg("user", "user", vec![text("next")], Value::Null),
                results(&["t", "missing"]),
            ],
            vec![
                g(&[], &[]),
                g(&[], &["t"]),
                g(&[], &[]),
                g(&["next"], &[]),
                g(&[], &[]),
            ],
        ),
    ];
    for (name, messages, expected) in cases {
        assert_eq!(shape(group_messages(messages)), expected, "{name}");
    }
}
