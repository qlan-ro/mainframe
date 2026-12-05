//! #467: a Claude sub-agent that delegates a task of its own is handed the
//! task's result as a user record of its launch round. Its card reads that
//! record as its own transcript does: the result is absorbed by the agent's
//! own `delegate_task` card and opens the next part, live (the stream through
//! `events::handle_stdout`) and from history (`history::load_history`) alike.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    dead_code,
    reason = "Test assertions and scenarios; shared parity helpers this suite does not call"
)]

#[path = "turn_parity/claude_runs.rs"]
mod claude_runs;
#[path = "turn_parity/claude_scenarios.rs"]
mod claude_scenarios;
#[path = "turn_parity/support.rs"]
mod support;

use claude_scenarios::{SUBAGENT_TASK, subagent_with};
use mainframe_acp::EncodedItem;
use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, TurnItemMeta, TurnRole};
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};
use support::{Level, assert_turns_eq, full_turns_without_live_presentation, turns};

const DELEGATE: &str = "toolu_child_delegate";

/// One record of the agent's transcript, as the CLI writes it.
fn record(n: u32, kind: &str, message: Value, result: Option<Value>) -> String {
    let mut record = json!({"sessionId": "7a3c0e52-4f1b-4d2a-9e61-0c5b9d2a4f17",
        "version": "2.1.280", "cwd": "/tmp/turn-parity", "isSidechain": true,
        "agentId": "a7c1f0d2", "type": kind,
        "parentUuid": (n > 1).then(|| format!("33333333-0000-4000-8000-00000000000{}", n - 1)),
        "uuid": format!("33333333-0000-4000-8000-00000000000{n}"),
        "timestamp": format!("2026-11-29T10:00:0{}.000Z", n + 1), "message": message});
    if let Some(result) = result {
        record["toolUseResult"] = result;
    }
    format!("{record}\n")
}

/// The agent delegates a task, is handed its result, and answers.
fn child() -> String {
    let result = "{\"taskId\":\"T1\",\"childChatId\":\"k\"}";
    let delivered = "<mainframe-task-result task=\"T1\" chat=\"k\" status=\"completed\">done</mainframe-task-result>";
    [
        record(1, "user", json!({"role": "user", "content": "Delegate the listing."}), None),
        record(2, "assistant", json!({"id": "msg_child_1", "type": "message", "role": "assistant",
            "model": "claude-opus-4-8", "stop_reason": "tool_use", "content": [{"type": "tool_use",
                "id": DELEGATE, "name": "mcp__mainframe__delegate_task", "input": {"prompt": "list"}}]}),
            None),
        record(3, "user", json!({"role": "user", "content": [{"type": "tool_result",
            "tool_use_id": DELEGATE, "content": result}]}), Some(json!(result))),
        record(4, "user", json!({"role": "user", "content": delivered}), None),
        record(5, "assistant", json!({"id": "msg_child_2", "type": "message", "role": "assistant",
            "model": "claude-opus-4-8", "stop_reason": "end_turn",
            "content": [{"type": "text", "text": "Got it."}]}), None),
    ]
    .concat()
}

/// The card's own items, each with its stamp.
fn child_steps(display: &[DisplayMessage]) -> Vec<(String, TurnItemMeta)> {
    let card = format!("tool:{SUBAGENT_TASK}");
    turns(display, Level::Full)
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let ns = match &item {
                EncodedItem::Thought { .. } => return None,
                EncodedItem::Message { meta, .. } | EncodedItem::ToolCall { meta, .. } => {
                    meta.as_ref()?.get(MAINFRAME_META_NAMESPACE)?.clone()
                }
            };
            (ns.get("parentToolCallId")?.as_str()? == card).then_some(())?;
            Some((
                item.id().to_string(),
                serde_json::from_value(ns["turn"].clone()).ok()?,
            ))
        })
        .collect()
}

#[tokio::test]
async fn a_sub_agents_nested_task_result_is_absorbed_live_and_from_history() {
    let (live, history) = subagent_with(&child()).await;
    assert_turns_eq(
        &full_turns_without_live_presentation(&live),
        &full_turns_without_live_presentation(&history),
        "claude sub-agent with a nested task, full",
    );
    let steps = child_steps(&live);
    let read: Vec<(TurnRole, u32, Option<Vec<String>>)> = steps
        .iter()
        .map(|(_, turn)| (turn.role, turn.part, turn.absorbed_by.clone()))
        .collect();
    // The agent's delegate card, the result it is handed (a user record the
    // card absorbs, opening part 1) and its answer in that part.
    assert_eq!(
        read,
        [
            (TurnRole::Work, 0, None),
            (TurnRole::Prompt, 1, Some(vec![DELEGATE.to_string()])),
            (TurnRole::Answer, 1, None),
        ],
        "{steps:#?}"
    );
    assert_eq!(steps, child_steps(&history));
}
