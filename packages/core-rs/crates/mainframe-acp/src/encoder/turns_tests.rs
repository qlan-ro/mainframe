use super::*;
use crate::encoder::encode_containers;
use serde_json::json;

fn message(id: &str, kind: &str, content: Value, meta: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": "t",
        "content": content, "metadata": meta,
    }))
    .unwrap()
}

fn text(text: &str) -> Value {
    json!({"type": "text", "text": text})
}

fn tool(id: &str) -> Value {
    json!({"type": "tool_call", "id": id, "name": "Bash", "input": {}, "category": "default",
        "result": {"content": "ok", "isError": false}})
}

fn group(key: &str) -> Value {
    json!({ "turnGroup": key })
}

/// `(item id, part, role)` of every item, in order.
fn turns(messages: &[DisplayMessage]) -> Vec<(String, String, u64, String)> {
    encode_containers(messages, None)
        .into_iter()
        .flatten()
        .map(|item| {
            let turn = ns(&item).unwrap()["turn"].clone();
            (
                item.id().to_string(),
                turn["id"].as_str().unwrap().to_string(),
                turn["part"].as_u64().unwrap(),
                turn["role"].as_str().unwrap().to_string(),
            )
        })
        .collect()
}

#[test]
fn a_turn_spans_from_its_prompt_to_the_next_and_leading_containers_form_their_own() {
    let messages = vec![
        message("lead", "assistant", json!([text("hello")]), json!(null)),
        message("u1", "user", json!([text("one")]), json!(null)),
        message("a1", "assistant", json!([text("reply")]), json!(null)),
        message("u2", "user", json!([text("two")]), json!(null)),
    ];
    assert_eq!(turn_spans(&messages), vec![0..1, 1..3, 3..4]);
    let got = turns(&messages);
    assert_eq!(got[0].1, "turn:lead");
    assert_eq!(
        got[1],
        (
            "message:0:top:u1".into(),
            "turn:u1".into(),
            0,
            "prompt".into()
        )
    );
    assert_eq!(got[2].1, "turn:u1");
    assert_eq!(got[3].1, "turn:u2");
}

#[test]
fn a_background_reply_opens_a_new_part_and_each_ended_part_keeps_its_answer() {
    let messages = vec![
        message("u1", "user", json!([text("go")]), json!(null)),
        message(
            "a1",
            "assistant",
            json!([text("Starting."), tool("t1"), text("Both done.")]),
            group("g1"),
        ),
        message("a2", "assistant", json!([text("Progress.")]), group("g2")),
        message("u2", "user", json!([text("next")]), json!(null)),
    ];
    let got = turns(&messages);
    let roles: Vec<_> = got
        .iter()
        .map(|(id, _, part, role)| (id.as_str(), *part, role.as_str()))
        .collect();
    assert_eq!(
        roles,
        [
            ("message:0:top:u1", 0, "prompt"),
            ("message:0:top:a1", 0, "work"),
            ("tool:t1", 0, "work"),
            ("message:1:top:a1", 0, "answer"),
            ("message:0:top:a2", 1, "answer"),
            ("message:0:top:u2", 0, "prompt"),
        ]
    );
}

#[test]
fn the_open_part_answers_only_with_prose_after_its_last_step() {
    let running = vec![
        message("u1", "user", json!([text("go")]), json!(null)),
        message(
            "a1",
            "assistant",
            json!([text("Let me check."), tool("t1")]),
            json!(null),
        ),
    ];
    assert!(
        turns(&running)
            .iter()
            .all(|(_, _, _, role)| role != "answer")
    );
    let done = vec![
        message("u1", "user", json!([text("go")]), json!(null)),
        message(
            "a1",
            "assistant",
            json!([text("Let me check."), tool("t1"), text("Done.")]),
            json!(null),
        ),
    ];
    let answers: Vec<_> = turns(&done)
        .into_iter()
        .filter(|(_, _, _, role)| role == "answer")
        .map(|(id, ..)| id)
        .collect();
    assert_eq!(answers, ["message:1:top:a1"]);
}

#[test]
fn a_range_carries_the_same_stamps_as_the_whole_encoding() {
    let messages = vec![
        message("u1", "user", json!([text("go")]), json!(null)),
        message(
            "a1",
            "assistant",
            json!([text("one"), tool("t1"), text("two")]),
            group("g1"),
        ),
        message("a2", "assistant", json!([text("three")]), group("g2")),
    ];
    let whole = encode_containers(&messages, None);
    let range = crate::history_window::encode_range(&messages, None, 1, 2);
    assert_eq!(range, whole[1..2].to_vec());
}

#[test]
fn the_last_turn_id_matches_the_spans_cut() {
    let user = |id: &str, meta: Value| message(id, "user", json!([text(id)]), meta);
    let reply = |id: &str| message(id, "assistant", json!([text(id)]), json!(null));
    let marker = |id: &str| message(id, "system", json!([{"type": "compaction"}]), json!(null));
    assert_eq!(last_turn_id(&[]), None);
    assert_eq!(last_turn_id(&[reply("lead")]).as_deref(), Some("turn:lead"));
    // The last prompt's turn, led by its marker; a queued prompt after it
    // and a steered one inside it start nothing.
    let messages = vec![
        user("u1", json!(null)),
        reply("a1"),
        marker("m"),
        user("u2", json!(null)),
        user("s", json!({"steered": true})),
        reply("a2"),
        user("q", json!({"queued": true})),
    ];
    let spans = turn_spans(&messages);
    let last = spans.last().unwrap();
    assert_eq!(messages[last.start].id, "m");
    assert_eq!(last_turn_id(&messages).as_deref(), Some("turn:m"));
}
