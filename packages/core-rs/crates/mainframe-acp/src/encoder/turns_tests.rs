use super::*;
use crate::encoder::encode_containers;
use serde_json::{Value, json};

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

/// `(item id, role, liveRole)` of every item, in order.
fn live_roles(messages: &[DisplayMessage]) -> Vec<(String, String, Option<String>)> {
    encode_containers(messages, None)
        .into_iter()
        .flatten()
        .map(|item| {
            let turn = ns(&item).unwrap()["turn"].clone();
            (
                item.id().to_string(),
                turn["role"].as_str().unwrap().to_string(),
                turn["liveRole"].as_str().map(str::to_string),
            )
        })
        .collect()
}

#[test]
fn the_last_part_answers_with_its_last_prose_and_says_what_differs_while_it_runs() {
    let stepped = vec![
        message("u1", "user", json!([text("go")]), json!(null)),
        message(
            "a1",
            "assistant",
            json!([text("Let me check."), tool("t1")]),
            json!(null),
        ),
    ];
    // Ended, the desktop shows the prose as the answer; running, the prose
    // after the last step (none) is.
    let some = |role: &str| Some(role.to_string());
    assert_eq!(
        live_roles(&stepped),
        [
            ("message:0:top:u1".into(), "prompt".into(), None),
            ("message:0:top:a1".into(), "answer".into(), some("work")),
            ("tool:t1".into(), "work".into(), None),
        ]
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
    let got = live_roles(&done);
    let answers: Vec<_> = got
        .iter()
        .filter(|(_, role, _)| role == "answer")
        .map(|(id, ..)| id.as_str())
        .collect();
    assert_eq!(answers, ["message:1:top:a1"]);
    assert!(got.iter().all(|(_, _, live)| live.is_none()));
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

#[test]
fn prose_before_a_question_is_an_answer_and_marker_tools_never_break_one() {
    let call = |id: &str, name: &str| {
        json!({"type": "tool_call", "id": id, "name": name, "input": {}, "category": "default",
            "result": {"content": "ok", "isError": false}})
    };
    let messages = vec![
        message("u1", "user", json!([text("go")]), json!(null)),
        message(
            "a1",
            "assistant",
            json!([
                tool("t1"),
                text("Which one?"),
                call("q1", "AskUserQuestion"),
                tool("t2"),
                text("Loading the skill."),
                call("s1", "Skill"),
                text("Done."),
            ]),
            json!(null),
        ),
        message("u2", "user", json!([text("next")]), json!(null)),
    ];
    let roles: Vec<(String, String)> = turns(&messages)
        .into_iter()
        .map(|(id, _, _, role)| (id, role))
        .collect();
    let role = |id: &str| {
        roles
            .iter()
            .find(|(item, _)| item.contains(id))
            .unwrap()
            .1
            .clone()
    };
    assert_eq!(role("tool:q1"), "marker");
    assert_eq!(role("tool:s1"), "marker");
    assert_eq!(role("tool:t2"), "work");
    let answers: Vec<&str> = roles
        .iter()
        .filter(|(_, role)| role == "answer")
        .map(|(id, _)| id.as_str())
        .collect();
    // The question's prose, and the ended part's last run of prose, which
    // the skill marker between its two texts does not break.
    assert_eq!(answers.len(), 3, "{roles:?}");
}
