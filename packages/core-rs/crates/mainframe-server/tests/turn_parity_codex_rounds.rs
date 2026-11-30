//! #467: a Codex sub-agent card reopened by `sendInput` holds two rounds of
//! the child's thread, and Codex renders no child prompt between them. Each
//! round is read as a turn of the agent's own, watched live (the recorded
//! stream through `event_mapper::handle_notification`) and reopened from
//! history (`CodexSession::load_history`) alike.
//!
//! The recording is the collab recording with a failed command added to the
//! child's first turn, and a `sendInput` round after it that repeats the
//! command successfully and answers again.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    dead_code,
    reason = "Test assertions and scenarios; shared parity helpers this suite does not call"
)]

#[path = "turn_parity/codex_history.rs"]
mod codex_history;
#[path = "turn_parity/support.rs"]
mod support;

use codex_history::{Recording, registry, run_history};
use mainframe_acp::EncodedItem;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_adapter_codex::thread_registry::ThreadRegistryDeps;
use mainframe_types::acp::extensions::{
    MAINFRAME_META_NAMESPACE, StepOutcome, TurnItemMeta, TurnRole,
};
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};
use support::{
    Level, LiveChat, assert_turns_eq, codex_categories, ids, stream_turns, without_prompts,
};

const CHAT_ID: &str = "chat-turn-parity-rounds";
const PARENT: &str = "019fafe0-1385-7662-a89d-2a1461966b2a";
const PARENT_TURN: &str = "019fafe0-148a-7311-8a8d-b6a554b81148";
const CHILD: &str = "019fafe0-42b0-7703-91ae-1900bf8f1805";
const CHILD_TURN: &str = "019fafe0-42e3-7be3-b90e-c3557e0b9072";
const CARD: &str = "call_4Sektr7DEdLzGCaKGNEcUVl4";

/// The id the daemon mints for a prompt it sends (`codex_history` reads it).
pub(crate) fn daemon_id(item: &Value) -> String {
    format!("daemon-sent-{}", item["id"].as_str().unwrap())
}

fn completed(thread: &str, turn: &str, item: Value) -> Value {
    json!({"method": "item/completed", "params": {"item": item, "threadId": thread, "turnId": turn}})
}

fn command(id: &str, exit: i64) -> Value {
    json!({"type": "commandExecution", "id": id, "command": "make",
        "aggregatedOutput": if exit == 0 { "ok" } else { "boom" }, "exitCode": exit,
        "status": if exit == 0 { "completed" } else { "failed" }})
}

fn collab(id: &str, tool: &str, status: &str) -> Value {
    json!({"type": "collabAgentToolCall", "id": id, "tool": tool, "status": status,
        "senderThreadId": PARENT, "receiverThreadIds": [CHILD], "prompt": "again",
        "model": null, "reasoningEffort": null, "agentsStates": {}})
}

fn turn(method: &str, id: &str, status: &str) -> Value {
    json!({"method": method, "params": {"threadId": CHILD, "turn": {"id": id, "items": [],
        "status": status, "error": null, "startedAt": null, "completedAt": null, "durationMs": null}}})
}

/// The collab recording with the failed command in round 1 and the
/// `sendInput` round after the parent's `wait`.
fn reopened() -> Recording {
    let mut recording = Recording::load("collab-delegation-0.144.3.jsonl");
    let lines = &mut recording.lines;
    let answer = lines
        .iter()
        .position(|l| {
            l["params"]["threadId"] == CHILD && l["params"]["item"]["type"] == "agentMessage"
        })
        .unwrap();
    lines.insert(
        answer - 1,
        completed(CHILD, CHILD_TURN, command("cmd-1", 1)),
    );
    let waited = lines
        .iter()
        .rposition(|l| l["method"] == "item/completed" && l["params"]["item"]["tool"] == "wait")
        .unwrap();
    let round = [
        json!({"method": "item/started", "params": {"item": collab("call_send", "sendInput", "inProgress"),
            "threadId": PARENT, "turnId": PARENT_TURN}}),
        completed(
            PARENT,
            PARENT_TURN,
            collab("call_send", "sendInput", "completed"),
        ),
        turn("turn/started", "turn-2", "inProgress"),
        completed(CHILD, "turn-2", command("cmd-2", 0)),
        completed(
            CHILD,
            "turn-2",
            json!({"type": "agentMessage", "id": "msg-2",
            "text": "Round two.", "phase": "final_answer", "memoryCitation": null}),
        ),
        turn("turn/completed", "turn-2", "completed"),
    ];
    for (offset, line) in round.into_iter().enumerate() {
        lines.insert(waited + 1 + offset, line);
    }
    recording
}

fn run_live(recording: &Recording, registry: ThreadRegistryDeps) -> Vec<DisplayMessage> {
    let live = LiveChat::new(codex_categories());
    let sink = live.handler.build_sink(CHAT_ID, Some("session".into()));
    let mut state = CodexSessionState {
        registry_deps: Some(registry),
        ..CodexSessionState::default()
    };
    state.agent_message_partial.emit_interval_ms = 0;
    for line in &recording.lines {
        let params = &line["params"];
        let method = line["method"].as_str().unwrap();
        if method == "item/completed"
            && params["item"]["type"] == "userMessage"
            && params["threadId"] == recording.parent.as_str()
        {
            let item = &params["item"];
            let text = item["content"][0]["text"].as_str().unwrap_or_default();
            live.send_user(CHAT_ID, text, &daemon_id(item));
            continue;
        }
        handle_notification(method, params, &sink, &mut state);
    }
    live.display(CHAT_ID, &codex_categories())
}

/// The card's own steps (not its reasoning), each with its stamp.
fn child_steps(display: &[DisplayMessage]) -> Vec<(String, TurnItemMeta)> {
    let turns = stream_turns(display, Level::Full);
    turns
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let ns = match &item {
                EncodedItem::Thought { .. } => return None,
                EncodedItem::Message { meta, .. } | EncodedItem::ToolCall { meta, .. } => {
                    meta.as_ref()?.get(MAINFRAME_META_NAMESPACE)?.clone()
                }
            };
            (ns.get("parentToolCallId")? == &format!("tool:{CARD}")).then_some(())?;
            Some((
                item.id().to_string(),
                serde_json::from_value(ns["turn"].clone()).ok()?,
            ))
        })
        .collect()
}

#[tokio::test]
async fn a_reopened_sub_agent_card_reads_each_round_as_a_turn_live_and_from_history() {
    let recording = reopened();
    let dir = tempfile::tempdir().unwrap();
    let deps = registry(dir.path(), &[(CHILD, "Kant")]);
    let live = run_live(&recording, deps.clone());
    let history = run_history(&recording, deps).await;

    let (live_turns, history_turns) = (
        without_prompts(stream_turns(&live, Level::Full)),
        without_prompts(stream_turns(&history, Level::Full)),
    );
    let what = format!(
        "live {:?} vs history {:?}",
        ids(&live_turns),
        ids(&history_turns)
    );
    assert_turns_eq(&live_turns, &history_turns, &what);

    let steps = child_steps(&live);
    let read: Vec<(TurnRole, Option<StepOutcome>, bool)> = steps
        .iter()
        .map(|(_, turn)| (turn.role, turn.outcome, turn.facts.is_some()))
        .collect();
    // Round 1: the failed command, its answer; round 2: the same command,
    // now succeeding, and its own answer. Each round says its facts.
    assert_eq!(
        read,
        [
            (TurnRole::Work, Some(StepOutcome::Failed), true),
            (TurnRole::Answer, None, false),
            (TurnRole::Work, None, true),
            (TurnRole::Answer, None, false),
        ],
        "{steps:#?}"
    );
    assert_eq!(steps, child_steps(&history));
}

/// Round 2, findings 1 and 2: a step of the child's first turn completes
/// after its second turn started. Live, the adapter's presentation tracker
/// knows only a thread's current turn, so the late step carries no provider
/// turn (`transcript_presentation::item`); history files it under its own
/// turn. Both read it in the first round, and the second turn still opens a
/// round of its own.
#[tokio::test]
async fn a_late_step_of_an_earlier_child_turn_stays_in_its_round_live_and_from_history() {
    let mut recording = reopened();
    let started = recording
        .lines
        .iter()
        .position(|l| l["method"] == "turn/started" && l["params"]["turn"]["id"] == "turn-2")
        .unwrap();
    let mut late = command("cmd-late", 0);
    late["command"] = json!("ls");
    recording
        .lines
        .insert(started + 1, completed(CHILD, CHILD_TURN, late));
    let dir = tempfile::tempdir().unwrap();
    let deps = registry(dir.path(), &[(CHILD, "Kant")]);
    let live = run_live(&recording, deps.clone());
    let history = run_history(&recording, deps).await;

    let late_sources = |display: &[DisplayMessage]| {
        serde_json::to_string(display)
            .unwrap()
            .matches("\"sourceMessageId\":\"cmd-late\"")
            .count()
    };
    // Live, the late step has no provider turn to name.
    assert_eq!(late_sources(&live), 0);
    let steps = child_steps(&live);
    let message = |n: usize| format!("message:{n}:task:{CARD}");
    // The round's first answer stays its answer (Codex marks it final), and
    // the late step after it reads as the round's work.
    let read: Vec<(&str, TurnRole, Option<StepOutcome>, bool)> = steps
        .iter()
        .map(|(id, turn)| (id.as_str(), turn.role, turn.outcome, turn.facts.is_some()))
        .collect();
    assert_eq!(
        read,
        [
            (
                "tool:cmd-1",
                TurnRole::Work,
                Some(StepOutcome::Failed),
                true
            ),
            (&message(0), TurnRole::Answer, None, false),
            ("tool:cmd-late", TurnRole::Work, None, false),
            ("tool:cmd-2", TurnRole::Work, None, true),
            (&message(1), TurnRole::Answer, None, false),
        ],
        "{steps:#?}"
    );
    assert_eq!(steps, child_steps(&history));
}
