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
    assert_stream_eq(&live, &history, "claude prompt groups, item stream");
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
