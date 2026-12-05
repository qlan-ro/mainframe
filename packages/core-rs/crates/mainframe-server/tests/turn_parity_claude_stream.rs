//! #467 parity on the item stream today's clients consume: every Claude
//! scenario compared whole, each sub-agent's steps untrimmed, live against
//! history (`turn_parity_claude.rs` compares the turn-row preview). Also the
//! resumed sub-agent scenario: a round `SendMessage` resumed attaches to that
//! call, live (#1054) and from history.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

#[path = "turn_parity/claude_runs.rs"]
mod claude_runs;
#[path = "turn_parity/claude_scenarios.rs"]
mod claude_scenarios;
#[path = "turn_parity/support.rs"]
mod support;

use claude_scenarios::{RESUME_LAUNCH, RESUME_SEND, golden, prompt_groups, resume, subagent};
use mainframe_acp::EncodedItem;
use mainframe_types::display::DisplayMessage;
use support::{
    Level, assert_turns_eq, full_turns_without_live_presentation, ids, stream_turns, turns,
    without_live_presentation,
};

fn assert_stream_eq(live: &[DisplayMessage], history: &[DisplayMessage], what: &str) {
    let live = without_live_presentation(stream_turns(live, Level::Full));
    let history = without_live_presentation(stream_turns(history, Level::Full));
    assert_turns_eq(
        &live,
        &history,
        &format!(
            "{what}: live {:?} vs history {:?}",
            ids(&live),
            ids(&history)
        ),
    );
}

#[tokio::test]
async fn a_tool_call_turn_streams_the_same_items_live_and_from_history() {
    let (live, history) = golden().await;
    assert_stream_eq(&live, &history, "claude tool-call turn, item stream");
}

#[tokio::test]
async fn a_sub_agent_turn_streams_the_same_items_live_and_from_history() {
    let (live, history) = subagent().await;
    assert_stream_eq(&live, &history, "claude sub-agent turn, item stream");
}

#[tokio::test]
async fn a_background_task_reply_streams_the_same_items_live_and_from_history() {
    let (live, history) = prompt_groups().await;
    let live = support::without_presented_facts(without_live_presentation(stream_turns(
        &live,
        Level::Full,
    )));
    let history = support::without_presented_facts(without_live_presentation(stream_turns(
        &history,
        Level::Full,
    )));
    assert_eq!(live.len(), 2, "the prompt's turn and the reply's");
    assert_turns_eq(&live, &history, "claude prompt groups, item stream");
}

#[tokio::test]
async fn a_resumed_sub_agent_streams_the_same_items_live_and_from_history() {
    let (live, history) = resume().await;
    assert_stream_eq(&live, &history, "claude resumed sub-agent, item stream");
}

#[tokio::test]
async fn a_resumed_sub_agent_matches_field_for_field_live_and_from_history() {
    let (live, history) = resume().await;
    let live = full_turns_without_live_presentation(&live);
    let history = full_turns_without_live_presentation(&history);
    assert_turns_eq(
        &live,
        &history,
        &format!(
            "claude resumed sub-agent, full: live {:?} vs history {:?}",
            ids(&live),
            ids(&history)
        ),
    );
}

/// The tool calls each card holds, by the call it hangs under.
fn steps_under(display: &[DisplayMessage], call: &str) -> Vec<String> {
    turns(display, Level::Structure)
        .into_iter()
        .flatten()
        .filter_map(|item| match &item {
            EncodedItem::ToolCall { meta, .. }
                if meta
                    .as_ref()
                    .and_then(|m| m["_mainframe.dev"]["parentToolCallId"].as_str())
                    == Some(format!("tool:{call}").as_str()) =>
            {
                Some(item.id().to_string())
            }
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn each_round_of_a_resumed_sub_agent_hangs_under_the_call_that_ran_it() {
    let (live, history) = resume().await;
    for (side, display) in [("live", &live), ("history", &history)] {
        assert_eq!(
            steps_under(display, RESUME_LAUNCH),
            ["tool:toolu_child_r_ls"],
            "{side}: the launch keeps its own round"
        );
        assert_eq!(
            steps_under(display, RESUME_SEND),
            ["tool:toolu_child_r_du"],
            "{side}: the resumed round hangs under SendMessage"
        );
    }
}

/// The round each item under `call`'s card is stamped with, in order.
fn rounds_under(display: &[DisplayMessage], call: &str) -> Vec<Option<u64>> {
    let card = format!("tool:{call}");
    stream_turns(display, Level::Full)
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let ns = match &item {
                EncodedItem::Thought { .. } => return None,
                EncodedItem::Message { meta, .. } | EncodedItem::ToolCall { meta, .. } => {
                    meta.as_ref()?.get("_mainframe.dev")?.clone()
                }
            };
            (ns.get("parentToolCallId")?.as_str()? == card).then_some(())?;
            Some(ns["turn"]["round"].as_u64())
        })
        .collect()
}

/// #467 round 2 finding 1: the round a `SendMessage` card ran is numbered as
/// the agent's own transcript numbers it (its launch is round 0), live and
/// from history, though the card shows only that round.
#[tokio::test]
async fn a_resumed_rounds_card_numbers_its_round_as_the_agents_transcript_does() {
    let (live, history) = resume().await;
    for (side, display) in [("live", &live), ("history", &history)] {
        let launch = rounds_under(display, RESUME_LAUNCH);
        let resumed = rounds_under(display, RESUME_SEND);
        assert!(!launch.is_empty() && !resumed.is_empty(), "{side}");
        assert!(
            launch.iter().all(|r| *r == Some(0)),
            "{side}: launch {launch:?}"
        );
        assert!(
            resumed.iter().all(|r| *r == Some(1)),
            "{side}: resume {resumed:?}"
        );
    }
}

const SESSION: &str = "task-result-parity";

fn delivered_entries() -> [serde_json::Value; 4] {
    use serde_json::json;

    const DELIVERED: &str = "<mainframe-task-result task=\"task_1\" chat=\"chat_2\" status=\"completed\">done</mainframe-task-result>";
    let entry = |id: &str, parent: Option<&str>, kind: &str, text: &str| {
        json!({
            "type": kind, "uuid": id, "parentUuid": parent, "sessionId": SESSION,
            "timestamp": "2026-01-01T00:00:00.000Z",
            "message": {
                "id": id, "role": kind, "content": [{"type": "text", "text": text}],
                "stop_reason": if kind == "assistant" { Some("end_turn") } else { None },
            },
        })
    };
    [
        entry("u1", None, "user", "Start."),
        entry("a1", Some("u1"), "assistant", "Waiting."),
        entry("u2", Some("a1"), "user", DELIVERED),
        entry("a2", Some("u2"), "assistant", "Finished."),
    ]
}

#[tokio::test]
async fn a_delivered_task_result_opens_a_turn_of_its_own_live_and_from_history() {
    let entries = delivered_entries();
    let transcript: String = entries.iter().map(|entry| format!("{entry}\n")).collect();
    let live = claude_runs::run_live(&entries);
    let history = claude_runs::run_history(SESSION, &transcript, &[]).await;
    assert_stream_eq(&live, &history, "delivered task result");
    let turns = stream_turns(&history, Level::Full);
    let sizes: Vec<usize> = turns.iter().map(Vec::len).collect();
    assert_eq!(sizes, [2, 2]);
}

#[tokio::test]
async fn delivered_task_result_history_tail_matches_full_turn_row_window() {
    use mainframe_acp::encoder::encode_containers;
    use mainframe_acp::history_page::{PageOptions, prepare};
    use mainframe_acp::{SessionState, turn_rows};
    use mainframe_types::acp::extensions::HistoryPageParams;

    let mut entries = delivered_entries();
    let text = &mut entries[2]["message"]["content"][0]["text"];
    *text = serde_json::json!(format!("\u{feff}{}", text.as_str().unwrap()));
    let mut older = entries[0].clone();
    older["uuid"] = serde_json::json!("older");
    older["message"]["id"] = serde_json::json!("older");
    // Cross the tail reader's size floor without adding display items.
    let mut transcript = format!("{older}\n{}\n", " ".repeat(8 << 20));
    let mut anchor = older;
    anchor["uuid"] = serde_json::json!("anchor");
    anchor["message"]["id"] = serde_json::json!("anchor");
    transcript.push_str(&format!("{anchor}\n"));
    for entry in entries {
        transcript.push_str(&format!("{entry}\n"));
    }
    let (full, tail) = run_window(SESSION, &transcript).await;
    assert_eq!(tail.len(), 4);

    let items: Vec<_> = encode_containers(&full, None)
        .into_iter()
        .flatten()
        .collect();
    let (rows, _) = turn_rows::group(SessionState::new().diff(&items));
    let expected = rows.last().unwrap();
    let params = HistoryPageParams {
        session_id: tail[0].chat_id.clone(),
        before: items.last().unwrap().id().to_string(),
        containers: None,
        items: Some(1),
        turns: None,
        until_item_id: None,
    };
    let page = prepare(
        &tail,
        &params,
        PageOptions {
            turn_rows: true,
            ..Default::default()
        },
    );
    let rows = page.result.rows.unwrap();
    assert_eq!(rows.len(), 1);
    // The delivered result opens the last turn: the result and its reply.
    assert_eq!(expected.items.len(), 2);
    assert_eq!(rows[0].turn_id, expected.turn_id);
    assert_eq!(rows[0].items, expected.items[..1]);
    assert_eq!(rows[0].items_before.unwrap_or(0), 0);
}

async fn run_window(
    session_id: &str,
    transcript: &str,
) -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    use mainframe_adapter_api::{Adapter, WindowRequest};
    use mainframe_adapter_claude::adapter::ClaudeAdapter;
    use mainframe_display::display_pipeline::prepare_messages_for_client;
    use mainframe_types::adapter::SessionOptions;
    use support::{claude_categories, remap};

    const CHAT_ID: &str = "task-result-window";

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(format!("{session_id}.jsonl"));
    tokio::fs::write(&path, transcript).await.unwrap();
    let session = ClaudeAdapter::default().create_session(SessionOptions {
        project_path: dir.path().to_string_lossy().into_owned(),
        chat_id: Some(session_id.to_string()),
        mainframe_chat_id: CHAT_ID.to_string(),
        session_file_path: Some(path.to_string_lossy().into_owned()),
        fork_source: None,
    });
    let page = session
        .load_history_window(WindowRequest {
            turns: 1,
            enough: &|_| true,
        })
        .await
        .unwrap()
        .expect("Claude serves the optimized history tail");
    assert!(page.older);
    let full = session.load_history().await.unwrap();
    let display =
        |raw| prepare_messages_for_client(&remap(raw, CHAT_ID), Some(&claude_categories()));
    (display(full), display(page.messages))
}
