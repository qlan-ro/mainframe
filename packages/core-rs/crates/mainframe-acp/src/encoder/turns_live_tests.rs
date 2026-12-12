//! What a live revision re-sends. `replay` checks the client then holds the
//! full encoding.

use super::super::test_support::*;
use super::*;
use crate::encoder::{ENCODED_CONTAINERS, encode_containers};
use serde_json::{Value, json};

#[test]
fn a_revision_sends_what_changed_and_what_it_restamped() {
    let presented = |state: &str| {
        let mut source = source(&[0], "claude", "p1");
        source["presentation"]["state"] = json!(state);
        message(
            "a2",
            "assistant",
            json!([text("Done.")]),
            sourced(&[source]),
        )
    };
    let pending = call("t1", "Bash", json!({"command": "make"}), None);
    let running = vec![user("u1"), reply("a1", json!([&pending]))];
    let failed = vec![user("u1"), reply("a1", json!([bash("t1", "make", true)]))];
    let mut retried = failed.clone();
    retried.push(reply("a2", json!([bash("t2", "make", false)])));
    let mut finished = failed.clone();
    finished.push(presented("running"));
    let checking = reply("a1", json!([text("Checking.")]));
    let mut closed = running.clone();
    closed.push(user("u2"));
    let launching = |card: Value| {
        let delivered = message(
            "r1",
            "user",
            json!([task_result("T1", "completed")]),
            Value::Null,
        );
        vec![
            user("u1"),
            reply("a1", json!([card])),
            delivered,
            reply("a2", json!([text("Noted.")])),
        ]
    };
    let unnamed = call("d1", "mcp__mainframe__delegate_task", json!({}), None);
    let cases: [(&str, [Vec<_>; 2], &[usize]); 6] = [
        (
            "a call that failed",
            [running.clone(), failed.clone()],
            &[1],
        ),
        (
            "a retry clears the failure before it",
            [failed, retried],
            &[1, 2],
        ),
        (
            "the end changes the facts its first item carries",
            [
                finished.clone(),
                vec![
                    finished[0].clone(),
                    finished[1].clone(),
                    presented("completed"),
                ],
            ],
            &[0, 2],
        ),
        (
            "a prompt leaves the turn it closes as it was",
            [running, closed],
            &[2],
        ),
        (
            "a container that goes gives its role back to the one before it",
            [
                vec![user("u1"), checking.clone(), reply("a2", json!([pending]))],
                vec![user("u1"), checking],
            ],
            &[1],
        ),
        (
            "a card that names its task late links the result in a later turn",
            [launching(unnamed), launching(delegate("d1", "T1"))],
            &[1, 2],
        ),
    ];
    for (case, steps, sent) in cases {
        assert_eq!(replay(&steps), [sent], "{case}");
    }
}

#[test]
fn a_streamed_update_encodes_and_sends_only_its_container() {
    let mut messages = vec![user("u1")];
    messages.extend((0..400).map(|n| {
        reply(
            &format!("a{n}"),
            json!([bash(&format!("t{n}"), "ls", false)]),
        )
    }));
    messages.push(reply("last", json!([text("Nearly")])));
    let mut live = LiveTurns::seeded(&messages, &encode_containers(&messages, None));
    let tail = messages.len() - 1;
    messages[tail] = reply("last", json!([text("Nearly done.")]));
    let before = ENCODED_CONTAINERS.get();
    let sent = live.apply(&messages, [tail], Some(StreamingLeafKind::Text));
    assert_eq!(ENCODED_CONTAINERS.get() - before, 1);
    assert_eq!(sent.iter().map(|(at, _)| *at).collect::<Vec<_>>(), [tail]);
}

/// A state seeded after the client's last frame re-sends whole turns.
#[test]
fn an_unseeded_state_sends_the_touched_turns_whole() {
    let messages: Vec<_> = ["u1", "u2", "u3"].map(user).into();
    let messages = [
        &messages[..],
        &[reply("a3", json!([text("two")])), user("u4")],
    ]
    .concat();
    let full = encode_containers(&messages, None);
    let sent = LiveTurns::seeded(&messages, &full).touched(&full, [3]);
    let expected: Vec<_> = (1..=3).map(|at| (at, full[at].clone())).collect();
    assert_eq!(sent, expected);
}
