//! #467 parity: a Claude turn watched live must equal the same turn reopened
//! from its JSONL transcript, compared turn by turn as the ACP items the
//! facade would send (`turn_parity/support.rs`).
//!
//! Live replays each transcript line through `events::handle_stdout` into a
//! real `EventHandler`, `MessageCache` and `IncrementalProjector`, the way a
//! spawned CLI's stdout drives a chat. The human prompt is appended by the
//! daemon's send path under the uuid it hands the CLI (see
//! `live_vs_cold_reload_golden.rs`). History runs `history::load_history` on
//! the same transcript written to disk, then the full display projection.
//!
//! Tests that fail today because the two parsers diverge are `#[ignore]`d with
//! the divergence named; the spec lists them
//! (`docs/specs/2026-11-29-todo-467-turn-grouped-rows.md`).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

#[path = "turn_parity/claude_runs.rs"]
mod claude_runs;
#[path = "turn_parity/support.rs"]
mod support;

use claude_runs::{lines, run_history, run_live};
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};
use support::{Level, assert_turns_eq, ids, turns};

const GOLDEN: &str = include_str!("fixtures/golden-session-with-tool-calls.jsonl");
const GOLDEN_SESSION: &str = "9d21c142-41f1-4474-a69e-926bea77010d";
const PROMPT_GROUPS: &str =
    include_str!("../../mainframe-adapter-claude/src/__fixtures__/hidden-prompt-groups.jsonl");
const PROMPT_GROUPS_SESSION: &str = "s-prompt-groups";
const SUBAGENT_PARENT: &str = include_str!("fixtures/turn-parity/claude-subagent.parent.jsonl");
const SUBAGENT_CHILD: &str =
    include_str!("fixtures/turn-parity/claude-subagent.agent-a7c1f0d2.jsonl");
const SUBAGENT_SESSION: &str = "7a3c0e52-4f1b-4d2a-9e61-0c5b9d2a4f17";
const SUBAGENT_TASK: &str = "toolu_task_1";

async fn golden() -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let live = run_live(&lines(GOLDEN));
    let history = run_history(GOLDEN_SESSION, GOLDEN, &[]).await;
    (live, history)
}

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
        &turns(&live, Level::Full),
        &turns(&history, Level::Full),
        "claude tool-call turn, full",
    );
}

/// The live stream of the sub-agent fixture: the parent's lines, with the
/// child's lines (tagged `parent_tool_use_id`, as stream-json delivers them)
/// arriving between the Task call and its result.
fn subagent_stream() -> Vec<Value> {
    let parent = lines(SUBAGENT_PARENT);
    let child: Vec<Value> = lines(SUBAGENT_CHILD)
        .into_iter()
        .map(|mut e| {
            let obj = e.as_object_mut().unwrap();
            obj.remove("isSidechain");
            obj.remove("agentId");
            obj.insert("parent_tool_use_id".into(), json!(SUBAGENT_TASK));
            if obj["type"] == "user"
                && let Some(text) = obj["message"]["content"].as_str().map(str::to_string)
            {
                obj["message"]["content"] = json!([{ "type": "text", "text": text }]);
            }
            e
        })
        .collect();
    let task_result = parent
        .iter()
        .position(|e| e["toolUseResult"]["agentId"].is_string())
        .unwrap();
    let mut stream = parent[..task_result].to_vec();
    stream.extend(child);
    stream.extend(parent[task_result..].iter().cloned());
    stream
}

async fn subagent() -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let live = run_live(&subagent_stream());
    let history = run_history(
        SUBAGENT_SESSION,
        SUBAGENT_PARENT,
        &[("a7c1f0d2", SUBAGENT_CHILD)],
    )
    .await;
    (live, history)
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
#[ignore = "#467: Claude live inlines the sub-agent's rows into the parent message (on_subagent_child -> append_nested_live); history leaves them out and stamps subagentFacts, loading the child on demand"]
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
#[ignore = "#467: as above, and history stamps subagentFacts (status, duration, tokens, nativeAgentId) on the parent row, which live never sets"]
async fn a_sub_agent_turn_matches_field_for_field_live_and_from_history() {
    let (live, history) = subagent().await;
    assert_turns_eq(
        &turns(&live, Level::Full),
        &turns(&history, Level::Full),
        "claude sub-agent turn, full",
    );
}

/// One prompt answered with tool calls, then a background task's
/// `<task-notification>` that the CLI injects as a hidden prompt and the
/// agent's reply to it: the realistic slice of the adversarial
/// `hidden-prompt-groups.jsonl` (its later lines are orphans, cycles and a
/// truncated record no live stream produces).
fn background_reply_transcript() -> Vec<Value> {
    const KEEP: &[&str] = &["u1", "a1", "a2", "a3", "r1", "r2", "a4", "tn1", "prog1"];
    PROMPT_GROUPS
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter(|e| e["uuid"].as_str().is_some_and(|u| KEEP.contains(&u)))
        .map(|mut e| {
            if e["uuid"] == "prog1" {
                e["parentUuid"] = json!("tn1");
            }
            e
        })
        .collect()
}

async fn prompt_groups() -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let stream = background_reply_transcript();
    let transcript: String = stream
        .iter()
        .map(|e| format!("{}\n", serde_json::to_string(e).unwrap()))
        .collect();
    let live = run_live(&stream);
    let history = run_history(PROMPT_GROUPS_SESSION, &transcript, &[]).await;
    (live, history)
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
#[ignore = "#467: live merges the reply to a background task's <task-notification> into the previous answer's text block (no item, no part of its own); neither path carries the turn's role/part meta yet"]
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
#[ignore = "#467: as above, and only history carries the prompt group (turnGroup, hiddenPromptEvent) the part boundary comes from"]
async fn a_background_task_reply_matches_field_for_field_live_and_from_history() {
    let (live, history) = prompt_groups().await;
    let live = turns(&live, Level::Full);
    let history = turns(&history, Level::Full);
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
