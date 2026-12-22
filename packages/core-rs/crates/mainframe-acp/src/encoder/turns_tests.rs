//! Where each item sits: its turn, its part, its role, and a delegated
//! chat's rounds.

use super::test_support::*;
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

#[test]
fn every_item_takes_its_turn_its_part_and_its_role() {
    let grouped =
        |id, content, key: &str| message(id, "assistant", content, json!({"turnGroup": key}));
    let marker = message("m", "system", json!([{"type": "compaction"}]), Value::Null);
    let steered = message("s", "user", json!([text("s")]), json!({"steered": true}));
    let queued = message("q", "user", json!([text("q")]), json!({"queued": true}));
    let cases: [(&str, Vec<DisplayMessage>, &[&str]); 7] = [
        (
            "what comes before the first prompt is a turn of its own",
            vec![
                reply("lead", json!([text("hello")])),
                user("u1"),
                reply("a1", json!([text("hi")])),
                user("u2"),
            ],
            &[
                "message:0:top:lead turn:lead/0 answer",
                "message:0:top:u1 turn:u1/0 prompt",
                "message:0:top:a1 turn:u1/0 answer",
                "message:0:top:u2 turn:u2/0 prompt",
            ],
        ),
        (
            "a reply from another provider turn opens a part with its own answer",
            vec![
                user("u1"),
                grouped(
                    "a1",
                    json!([
                        text("Starting."),
                        bash("t1", "ls", false),
                        text("Both done.")
                    ]),
                    "g1",
                ),
                grouped("a2", json!([text("Progress.")]), "g2"),
                user("u2"),
            ],
            &[
                "message:0:top:u1 turn:u1/0 prompt",
                "message:0:top:a1 turn:u1/0 work",
                "tool:t1 turn:u1/0 work",
                "message:1:top:a1 turn:u1/0 answer",
                "message:0:top:a2 turn:u1/1 answer",
                "message:0:top:u2 turn:u2/0 prompt",
            ],
        ),
        (
            "prose a step left behind answers only once the turn has ended",
            vec![
                user("u1"),
                reply(
                    "a1",
                    json!([text("Let me check."), bash("t1", "ls", false)]),
                ),
            ],
            &[
                "message:0:top:u1 turn:u1/0 prompt",
                "message:0:top:a1 turn:u1/0 answer liveRole=work",
                "tool:t1 turn:u1/0 work",
            ],
        ),
        (
            "prose before a question answers, and event calls never end an answer",
            vec![
                user("u1"),
                reply(
                    "a1",
                    json!([
                        bash("t1", "ls", false),
                        text("Which one?"),
                        call("q1", "AskUserQuestion", json!({}), Some(("ok", false))),
                        bash("t2", "ls", false),
                        text("Loading the skill."),
                        call("s1", "Skill", json!({}), Some(("ok", false))),
                        text("Done."),
                    ]),
                ),
            ],
            &[
                "message:0:top:u1 turn:u1/0 prompt",
                "tool:t1 turn:u1/0 work",
                "message:0:top:a1 turn:u1/0 answer",
                "tool:q1 turn:u1/0 marker",
                "tool:t2 turn:u1/0 work",
                "message:1:top:a1 turn:u1/0 answer",
                "tool:s1 turn:u1/0 marker",
                "message:2:top:a1 turn:u1/0 answer",
            ],
        ),
        (
            "prose with a step between it and a question is work",
            vec![
                user("u1"),
                reply(
                    "a1",
                    json!([
                        text("Let me check."),
                        bash("t1", "ls", false),
                        call("q1", "AskUserQuestion", json!({}), Some(("ok", false))),
                        text("Done."),
                    ]),
                ),
            ],
            &[
                "message:0:top:u1 turn:u1/0 prompt",
                "message:0:top:a1 turn:u1/0 work",
                "tool:t1 turn:u1/0 work",
                "tool:q1 turn:u1/0 marker",
                "message:1:top:a1 turn:u1/0 answer",
            ],
        ),
        (
            "a marker leads the next turn; a steered prompt opens a part, a queued one nothing",
            vec![
                user("u1"),
                marker,
                user("u2"),
                steered,
                reply("a2", json!([text("Hi.")])),
                queued,
            ],
            &[
                "message:0:top:u1 turn:u1/0 prompt",
                "message:0:top:m turn:m/0 marker",
                "message:0:top:u2 turn:m/0 prompt",
                "message:0:top:s turn:m/1 prompt",
                "message:0:top:a2 turn:m/1 answer",
            ],
        ),
        (
            "a delivered task result opens a turn",
            vec![
                user("u1"),
                message(
                    "r1",
                    "user",
                    json!([task_result("t", "completed")]),
                    Value::Null,
                ),
                reply("a2", json!([bash("t2", "ls", false)])),
            ],
            &[
                "message:0:top:u1 turn:u1/0 prompt",
                "message:0:top:r1 turn:r1/0 prompt",
                "tool:t2 turn:r1/0 work",
            ],
        ),
    ];
    for (case, messages, expected) in cases {
        assert_eq!(lines(&messages), expected, "{case}");
    }
}

/// #555: a delegated chat numbers a round per prompt, however it is paged.
#[test]
fn only_a_delegated_chat_numbers_its_rounds() {
    let told = |id, kind: &str| {
        let said = format!(
            "<mainframe-agent-message from=\"parent\" kind=\"{kind}\">\nGo\n</mainframe-agent-message>"
        );
        message(id, "user", json!([text(&said)]), Value::Null)
    };
    let chat = |first: DisplayMessage| {
        vec![
            first,
            reply("a1", json!([text("Reviewing.")])),
            // One of its own tasks answers: a turn, but not a round.
            message(
                "r1",
                "user",
                json!([task_result("t", "completed")]),
                Value::Null,
            ),
            told("u2", "message"),
            reply("a3", json!([text("Tests pass.")])),
            user("u3"),
        ]
    };
    let rounds = |messages: &[DisplayMessage]| -> Vec<Option<u32>> {
        stamps(messages)
            .iter()
            .map(|(_, stamp)| stamp.round)
            .collect()
    };
    let delegated = chat(told("u1", "task"));
    let numbered = [0, 0, 0, 1, 1, 2].map(Some);
    assert_eq!(rounds(&delegated), numbered);
    let params =
        serde_json::from_value(json!({"sessionId": "c", "before": "u3", "turns": 1})).unwrap();
    let page = crate::history_page::prepare(&delegated, &params, Default::default());
    let paged: Vec<_> = stamps_of(&page.containers)
        .iter()
        .map(|(_, stamp)| stamp.round)
        .collect();
    assert_eq!(
        (page.start, paged),
        (3, numbered[3..5].to_vec()),
        "a page of the second round"
    );

    for (case, messages) in [
        ("a chat the user opened", chat(user("u1"))),
        ("a chat launched by an agent", chat(told("u1", "launch"))),
        (
            "a window that starts after the task",
            delegated[3..].to_vec(),
        ),
    ] {
        assert!(rounds(&messages).iter().all(Option::is_none), "{case}");
    }
}
