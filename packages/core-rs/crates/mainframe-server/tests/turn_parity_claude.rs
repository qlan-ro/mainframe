//! #467 parity: a Claude turn watched live must equal the same turn reopened
//! from its JSONL transcript, compared turn by turn as the ACP items the
//! facade would send (`turn_parity/support.rs`).
//!
//! Live replays each transcript line through `events::handle_stdout` into a
//! real `EventHandler`, `MessageCache` and `IncrementalProjector`, the way a
//! spawned CLI's stdout drives a chat. The human prompt is appended by the
//! daemon's send path under the uuid it hands the CLI, and the CLI echoes it
//! back as a replay (see `live_vs_cold_reload_golden.rs`). History runs
//! `history::load_history` on the same transcript written to disk, then the
//! full display projection. Every scenario agrees at both levels; the spec
//! lists what they cover (`docs/specs/2026-11-29-todo-467-turn-grouped-rows.md`).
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

use claude_scenarios::{golden, prompt_groups, subagent};
use serde_json::{Value, json};
use support::{Level, assert_turns_eq, full_turns_without_live_presentation, ids, turns};

#[tokio::test]
async fn a_tool_call_turn_draws_the_same_live_and_from_history() {
    let (live, history) = golden().await;
    assert_turns_eq(
        &turns(&live, Level::Structure),
        &turns(&history, Level::Structure),
        "claude tool-call turn, structure",
    );
}

#[tokio::test]
async fn a_tool_call_turn_matches_field_for_field_live_and_from_history() {
    let (live, history) = golden().await;
    assert_turns_eq(
        &full_turns_without_live_presentation(&live),
        &full_turns_without_live_presentation(&history),
        "claude tool-call turn, full",
    );
}

#[tokio::test]
async fn a_sub_agent_turn_keeps_its_parent_rows_live_and_from_history() {
    let (live, history) = subagent().await;
    let top = |turns: Vec<Vec<mainframe_acp::EncodedItem>>| -> Vec<Vec<String>> {
        turns
            .into_iter()
            .map(|t| {
                t.into_iter()
                    .filter(|i| !child_of_task(i))
                    .map(|i| i.id().to_string())
                    .collect()
            })
            .collect()
    };
    assert_eq!(
        top(turns(&live, Level::Structure)),
        top(turns(&history, Level::Structure)),
        "the parent's own rows (prompt, text, the Task call, the answer) agree"
    );
}

fn child_of_task(item: &mainframe_acp::EncodedItem) -> bool {
    let meta = match item {
        mainframe_acp::EncodedItem::Message { meta, .. }
        | mainframe_acp::EncodedItem::Thought { meta, .. }
        | mainframe_acp::EncodedItem::ToolCall { meta, .. } => meta,
    };
    meta.as_ref()
        .and_then(|m| m["_mainframe.dev"]["parentToolCallId"].as_str())
        .is_some()
}

#[tokio::test]
async fn a_sub_agent_turn_draws_the_same_live_and_from_history() {
    let (live, history) = subagent().await;
    let live = turns(&live, Level::Structure);
    let history = turns(&history, Level::Structure);
    assert_turns_eq(
        &live,
        &history,
        &format!(
            "claude sub-agent turn, structure: live {:?} vs history {:?}",
            ids(&live),
            ids(&history)
        ),
    );
}

#[tokio::test]
async fn a_sub_agent_turn_matches_field_for_field_live_and_from_history() {
    let (live, history) = subagent().await;
    assert_turns_eq(
        &full_turns_without_live_presentation(&live),
        &full_turns_without_live_presentation(&history),
        "claude sub-agent turn, full",
    );
}

/// The answer texts of a turn as `(text, role, part)`, read from each agent
/// message item's `_meta["_mainframe.dev"].turn` (spec: the turn row).
fn prose(turn: &[mainframe_acp::EncodedItem]) -> Vec<(String, Value, Value)> {
    turn.iter()
        .filter_map(|item| match item {
            mainframe_acp::EncodedItem::Message {
                role: mainframe_acp::ItemRole::Agent,
                content,
                meta,
                ..
            } => {
                let text = content
                    .iter()
                    .filter_map(|block| match block {
                        mainframe_types::acp::content::ContentBlock::Text { text, .. } => {
                            Some(text.as_str())
                        }
                        _ => None,
                    })
                    .collect::<String>();
                let turn_meta = meta
                    .as_ref()
                    .map(|m| m["_mainframe.dev"]["turn"].clone())
                    .unwrap_or_default();
                Some((text, turn_meta["role"].clone(), turn_meta["part"].clone()))
            }
            _ => None,
        })
        .collect()
}

/// The #526 target (owner, 29 Nov: decision 3): a background task's reply
/// stays in the turn of the prompt it follows and starts a new part; the
/// prose before it stays its own item and stays an answer. Live and history
/// agree.
#[tokio::test]
async fn a_background_task_reply_starts_a_new_part_of_the_same_turn_live_and_from_history() {
    let (live, history) = prompt_groups().await;
    let live = turns(&live, Level::Structure);
    let history = turns(&history, Level::Structure);
    for (side, turns) in [("live", &live), ("history", &history)] {
        assert_eq!(turns.len(), 1, "{side}: one turn for one visible prompt");
        let answers: Vec<_> = prose(&turns[0])
            .into_iter()
            .filter(|(_, role, _)| role == "answer")
            .collect();
        assert_eq!(
            answers,
            vec![
                (
                    "Both checks finished.".to_string(),
                    json!("answer"),
                    json!(0)
                ),
                (
                    "Progress: the build passed.".to_string(),
                    json!("answer"),
                    json!(1)
                ),
            ],
            "{side}: each part's last prose is its own answer item, in order"
        );
    }
    assert_turns_eq(
        &live,
        &history,
        &format!(
            "claude prompt groups, structure: live {:?} vs history {:?}",
            ids(&live),
            ids(&history)
        ),
    );
}

#[tokio::test]
async fn a_background_task_reply_matches_field_for_field_live_and_from_history() {
    let (live, history) = prompt_groups().await;
    let live = full_turns_without_live_presentation(&live);
    let history = full_turns_without_live_presentation(&history);
    assert_turns_eq(
        &live,
        &history,
        &format!(
            "claude prompt groups, full: live {:?} vs history {:?}",
            ids(&live),
            ids(&history)
        ),
    );
}

/// The rows a turn-rows client receives (turn id, origin, items) are the
/// same watched live and reopened (#467 PR 2).
#[tokio::test]
async fn turn_rows_are_the_same_live_and_from_history() {
    for (what, (live, history)) in [
        ("tool-call turn", golden().await),
        ("sub-agent turn", subagent().await),
        ("background reply", prompt_groups().await),
    ] {
        let live = support::row_values(&live, Level::Structure);
        let history = support::row_values(&history, Level::Structure);
        assert!(!live.is_empty(), "{what}: no rows");
        assert_eq!(
            live, history,
            "claude {what}: rows differ (live vs history)"
        );
    }
}
