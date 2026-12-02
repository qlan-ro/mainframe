//! A delegated task's rounds on its top-level stamps (#555): its transcript
//! numbers them as a sub-agent's does, alike in a full encoding, a live
//! revision, a resumed tail and a history page. Other chats carry none.
use super::*;
use crate::encoder::{EncodedItem, encode_containers};
use crate::history_window::encode_range;
use mainframe_types::acp::extensions::HistoryPageParams;
use serde_json::{Value, json};

fn message(id: &str, kind: &str, text: &str) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "child", "type": kind, "timestamp": "t",
        "content": [{"type": "text", "text": text}],
    }))
    .unwrap()
}

/// A delegated child: its task, a result one of its own tasks delivered, a
/// follow-up from its parent, and the user's own prompt.
fn child_transcript() -> Vec<DisplayMessage> {
    vec![
        message(
            "u1",
            "user",
            "<mainframe-agent-message from=\"parent\" kind=\"task\">\nReview it\n</mainframe-agent-message>",
        ),
        message("a1", "assistant", "Reviewing."),
        message(
            "r1",
            "user",
            "<mainframe-task-result task=\"t\" chat=\"grandchild\" status=\"completed\">\nDone\n</mainframe-task-result>",
        ),
        message("a2", "assistant", "The check passed."),
        message(
            "u2",
            "user",
            "<mainframe-agent-message from=\"parent\" kind=\"message\">\nAlso the tests\n</mainframe-agent-message>",
        ),
        message("a3", "assistant", "Tests pass."),
        message("u3", "user", "Thanks"),
        message("a4", "assistant", "Anytime."),
    ]
}

fn rounds(containers: &[Vec<EncodedItem>]) -> Vec<Option<u32>> {
    containers
        .iter()
        .map(|items| {
            let turns: Vec<Option<u32>> = items
                .iter()
                .map(|item| stamp_of(item).and_then(|turn| turn.round))
                .collect();
            assert!(turns.windows(2).all(|pair| pair[0] == pair[1]));
            turns[0]
        })
        .collect()
}

const EXPECTED: [Option<u32>; 8] = [
    Some(0),
    Some(0),
    // A delivered result opens a turn, not a round.
    Some(0),
    Some(0),
    Some(1),
    Some(1),
    Some(2),
    Some(2),
];

#[test]
fn a_delegated_chat_numbers_each_prompts_round_but_not_a_delivered_result() {
    let messages = child_transcript();
    assert_eq!(rounds(&encode_containers(&messages, None)), EXPECTED);
}

#[test]
fn a_second_round_streams_live_with_its_round() {
    let messages = child_transcript();
    let first = &messages[..4];
    let mut live = LiveTurns::seeded(first, &encode_containers(first, None));
    // The parent's follow-up arrives, then its reply streams.
    let sent = live.apply(&messages[..5], [4], None);
    assert_eq!(
        sent.iter().map(|(o, _)| *o).collect::<Vec<_>>(),
        [4],
        "earlier rounds keep their stamps"
    );
    assert_eq!(rounds(std::slice::from_ref(&sent[0].1)), [Some(1)]);
    let sent = live.apply(&messages[..6], [5], None);
    let reply = sent.iter().find(|(o, _)| *o == 5).unwrap();
    assert_eq!(rounds(std::slice::from_ref(&reply.1)), [Some(1)]);
}

#[test]
fn a_resumed_tail_and_a_history_page_keep_the_transcripts_round_numbers() {
    let messages = child_transcript();
    // The tail a resume replays starts at the second round.
    assert_eq!(rounds(&encode_range(&messages, None, 4, 8)), EXPECTED[4..]);
    // Paging back one turn at a time from the third round's prompt.
    let params = |before: &str| -> HistoryPageParams {
        serde_json::from_value(json!({"sessionId": "child", "before": before, "turns": 1})).unwrap()
    };
    let page = crate::history_page::prepare(&messages, &params("u3"), Default::default());
    assert_eq!(page.start, 4);
    assert_eq!(rounds(&page.containers), [Some(1), Some(1)]);
    let older = crate::history_page::prepare(&messages, &params("u2"), Default::default());
    assert_eq!(rounds(&older.containers), [Some(0), Some(0)]);
    let value: Value = serde_json::to_value(&page.containers[0][0]).unwrap();
    assert!(value.to_string().contains("\"round\":1"), "{value}");
}

#[test]
fn an_ordinary_chat_or_a_window_without_the_task_prompt_carries_no_rounds() {
    let mut ordinary = child_transcript();
    ordinary[0] = message("u1", "user", "Review it");
    assert!(
        rounds(&encode_containers(&ordinary, None))
            .iter()
            .all(Option::is_none)
    );
    // A window that starts after the task's prompt cannot number rounds yet.
    let window = &child_transcript()[4..];
    assert!(
        rounds(&encode_containers(window, None))
            .iter()
            .all(Option::is_none)
    );
    // A launched chat's opening agent message is no task either.
    let mut launched = child_transcript();
    launched[0] = message(
        "u1",
        "user",
        "<mainframe-agent-message from=\"parent\" kind=\"launch\">\nGo\n</mainframe-agent-message>",
    );
    assert!(
        rounds(&encode_containers(&launched, None))
            .iter()
            .all(Option::is_none)
    );
}
