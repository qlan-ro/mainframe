use super::*;
use crate::encoder::{ENCODED_CONTAINERS, encode_containers};
use serde_json::{Value, json};

fn message(id: &str, kind: &str, content: Value, meta: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": "t",
        "content": content, "metadata": meta,
    }))
    .unwrap()
}

fn user(id: &str) -> DisplayMessage {
    message(id, "user", json!([text(id)]), json!(null))
}

fn steered(id: &str) -> DisplayMessage {
    message(id, "user", json!([text(id)]), json!({"steered": true}))
}

fn reply(id: &str, content: Value) -> DisplayMessage {
    message(id, "assistant", content, json!(null))
}

fn compaction(id: &str) -> DisplayMessage {
    message(id, "system", json!([{"type": "compaction"}]), json!(null))
}

fn text(text: &str) -> Value {
    json!({"type": "text", "text": text})
}

fn tool(id: &str) -> Value {
    json!({"type": "tool_call", "id": id, "name": "Bash", "input": {}, "category": "default",
        "result": {"content": "ok", "isError": false}})
}

/// Replays `steps` as live revisions (each one's changed ordinals are the
/// containers that differ from the step before) onto a client seeded with
/// the first, and checks after every step that the client holds exactly the
/// full encoding. Returns what each revision sent.
fn replay(steps: &[Vec<DisplayMessage>]) -> Vec<Vec<(usize, Vec<EncodedItem>)>> {
    let mut client = encode_containers(&steps[0], None);
    let mut live = LiveTurns::seeded(&steps[0], &client);
    let mut sent = Vec::new();
    for pair in steps.windows(2) {
        let (before, after) = (&pair[0], &pair[1]);
        let changed = (0..after.len()).filter(|&i| before.get(i) != Some(&after[i]));
        let changes = live.apply(after, changed, None);
        client.resize_with(after.len(), Vec::new);
        for (ordinal, items) in &changes {
            client[*ordinal] = items.clone();
        }
        assert_eq!(client, encode_containers(after, None), "after {after:#?}");
        sent.push(changes);
    }
    sent
}

#[test]
fn a_revision_replay_converges_on_the_full_encoding() {
    let u1 = user("u1");
    let start = vec![u1.clone(), reply("a1", json!([text("Let")]))];
    let streamed = vec![u1.clone(), reply("a1", json!([text("Let me check.")]))];
    let stepped = vec![
        u1.clone(),
        reply("a1", json!([text("Let me check."), tool("t1")])),
    ];
    let mut answered = stepped.clone();
    answered.push(reply("a2", json!([text("Done.")])));
    let mut steering = answered.clone();
    steering.extend([steered("s1"), reply("a3", json!([text("Also done.")]))]);
    let mut compacted = steering.clone();
    compacted.push(compaction("c1"));
    let mut next = compacted.clone();
    next.extend([user("u2"), reply("a4", json!([text("Hi.")]))]);
    let mut shrunk = next.clone();
    shrunk.truncate(next.len() - 2);
    replay(&[
        start, streamed, stepped, answered, steering, compacted, next, shrunk,
    ]);
}

#[test]
fn a_new_prompt_leaves_the_turn_it_closes_as_it_was_sent() {
    let open = vec![
        user("u1"),
        reply("a1", json!([text("Checking."), tool("t1")])),
    ];
    let mut closed = open.clone();
    closed.push(user("u2"));
    let sent = replay(&[open, closed]);
    let ordinals: Vec<usize> = sent[0].iter().map(|(o, _)| *o).collect();
    // `a1`'s prose was already stamped with its ended role (and its live
    // one); closing the turn changes neither.
    assert_eq!(ordinals, [2]);
}

#[test]
fn a_streamed_update_encodes_and_sends_only_its_container() {
    for tools in [10, 400] {
        let mut messages = vec![user("u1")];
        messages
            .extend((0..tools).map(|n| reply(&format!("a{n}"), json!([tool(&format!("t{n}"))]))));
        messages.push(reply("last", json!([text("Nearly")])));
        let mut live = LiveTurns::seeded(&messages, &encode_containers(&messages, None));
        let tail = messages.len() - 1;
        messages[tail] = reply("last", json!([text("Nearly done.")]));
        let before = ENCODED_CONTAINERS.with(std::cell::Cell::get);
        let sent = live.apply(&messages, [tail], Some(StreamingLeafKind::Text));
        let encoded = ENCODED_CONTAINERS.with(std::cell::Cell::get) - before;
        assert_eq!(encoded, 1, "{tools} tools");
        assert_eq!(sent.len(), 1, "{tools} tools");
        assert_eq!(sent[0].0, tail);
    }
}

#[test]
fn an_unseeded_state_sends_the_touched_turns_whole() {
    let messages = vec![
        user("u1"),
        reply("a1", json!([text("one")])),
        user("u2"),
        reply("a2", json!([text("two")])),
        user("u3"),
    ];
    let full = encode_containers(&messages, None);
    let live = LiveTurns::seeded(&messages, &full);
    let sent: Vec<usize> = live.touched(&full, [3]).iter().map(|(o, _)| *o).collect();
    assert_eq!(sent, [0, 1, 2, 3]);
}

#[test]
fn live_facts_converge_and_a_turns_end_resends_only_its_first_container() {
    let failing = json!({"type": "tool_call", "id": "t1", "name": "Bash",
        "input": {"command": "make"}, "category": "default"});
    let mut failed = failing.clone();
    failed["result"] = json!({"content": "boom", "isError": true});
    let mut fixed = failed.clone();
    fixed["id"] = json!("t2");
    fixed["result"] = json!({"content": "ok", "isError": false});
    let presented = |state: &str| {
        json!({"presentationSources": {"version": 1, "sources": [{
            "path": [0], "sourceMessageId": "s", "sourceBlockIndex": 0,
            "presentation": {"version": 1, "provider": "claude", "turnId": "p1",
                "state": state, "finalEligible": true,
                "timing": {"startedAtMs": 1_000, "completedAtMs": 2_000}},
        }]}})
    };
    let u1 = user("u1");
    let running = vec![u1.clone(), reply("a1", json!([failing]))];
    let broke = vec![u1.clone(), reply("a1", json!([failed.clone()]))];
    let retried = vec![
        u1.clone(),
        reply("a1", json!([failed.clone()])),
        reply("a2", json!([fixed.clone()])),
    ];
    let mut working = retried.clone();
    working.push(message(
        "a3",
        "assistant",
        json!([text("Done.")]),
        presented("running"),
    ));
    let mut finished = retried.clone();
    finished.push(message(
        "a3",
        "assistant",
        json!([text("Done.")]),
        presented("completed"),
    ));
    let sent = replay(&[running, broke, retried, working, finished]);
    // The end changes the facts the prompt's item carries: the prompt and
    // the container that changed go, nothing else.
    let last: Vec<usize> = sent[3].iter().map(|(o, _)| *o).collect();
    assert_eq!(last, [0, 3]);
}

#[test]
fn a_card_that_learns_its_task_late_restamps_the_results_in_later_turns() {
    let card = |result: Option<&str>| {
        let mut call = json!({"type": "tool_call", "id": "d1",
            "name": "mcp__mainframe__delegate_task", "input": {"task": "x"},
            "category": "default"});
        if let Some(content) = result {
            call["result"] = json!({"content": content, "isError": false});
        }
        call
    };
    let delivered = "<mainframe-task-result task=\"task_1\" chat=\"chat_2\" status=\"completed\">done</mainframe-task-result>";
    let launching = vec![
        user("u1"),
        reply("a1", json!([card(None)])),
        message("r1", "user", json!([text(delivered)]), json!(null)),
        reply("a2", json!([text("Noted.")])),
    ];
    let mut settled = launching.clone();
    settled[1] = reply(
        "a1",
        json!([card(Some(
            r#"{"taskId": "task_1", "childChatId": "chat_2"}"#
        ))]),
    );
    // `replay` checks the client then holds the full encoding: the delivered result
    // links to the card.
    let sent = replay(&[launching, settled]);
    let ordinals: Vec<usize> = sent[0].iter().map(|(o, _)| *o).collect();
    assert!(ordinals.contains(&2), "{ordinals:?}");
}

#[test]
fn a_delivered_task_result_opens_a_turn_whose_stamps_match_the_full_encoding() {
    let delivered = "<mainframe-task-result task=\"task_1\" chat=\"chat_2\" status=\"completed\">done</mainframe-task-result>";
    let messages = [
        user("u1"),
        reply("a1", json!([tool("t1")])),
        message("r1", "user", json!([text(delivered)]), json!(null)),
        reply("a2", json!([tool("t2")])),
    ];
    let steps: Vec<_> = (0..=messages.len())
        .map(|end| messages[..end].to_vec())
        .collect();
    replay(&steps);
    let encoded = encode_containers(&messages, None);
    let stamps: Vec<_> = encoded
        .iter()
        .flatten()
        .map(|item| stamp_of(item).unwrap())
        .collect();
    let ids: Vec<&str> = stamps.iter().map(|stamp| stamp.id.as_str()).collect();
    assert_eq!(ids, ["turn:u1", "turn:u1", "turn:r1", "turn:r1"]);
    assert_eq!(
        stamps[2].role,
        mainframe_types::acp::extensions::TurnRole::Prompt
    );
    assert_eq!((stamps[2].part, stamps[3].part), (0, 0));
    let alone = encode_containers(&messages[2..], None);
    let result = stamp_of(&alone[0][0]).unwrap();
    assert_eq!((result.id.as_str(), result.part), ("turn:r1", 0));
}

#[path = "turns_live_tests_completes.rs"]
mod completes;
