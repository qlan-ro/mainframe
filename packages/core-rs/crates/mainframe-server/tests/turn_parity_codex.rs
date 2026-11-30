//! #467 parity: a Codex turn watched live must equal the same turn reopened
//! from history, compared turn by turn as the ACP items the facade would send
//! (`turn_parity/support.rs`).
//!
//! Live replays a recorded `codex app-server` notification stream through
//! `event_mapper::handle_notification` into a real `EventHandler`,
//! `MessageCache` and `IncrementalProjector`. The user prompt is appended by
//! the daemon's send path under an id the daemon mints (Codex never echoes it
//! back). History runs the production `CodexSession::load_history` against a
//! fake app-server whose `thread/read` returns, per thread, the turns and
//! completed items of the same recording, which is what Codex persists.
//!
//! Both halves read the same temp sub-agent registry (`codex_history::registry`),
//! never the real `~/.codex/state_5.sqlite`; no registry has a rollout path,
//! so history reads every child through `thread/read`.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

#[path = "turn_parity/codex_history.rs"]
mod codex_history;
#[path = "turn_parity/support.rs"]
mod support;

use codex_history::{Recording, registry, registry_with_rollouts, run_history, run_history_with};
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_adapter_codex::thread_registry::ThreadRegistryDeps;
use mainframe_types::display::DisplayMessage;
use serde_json::Value;
use support::{
    Level, LiveChat, agent_turns, assert_turns_eq, codex_categories, ids, stream_turns, turns,
    without_prompts,
};

const CHAT_ID: &str = "chat-turn-parity";
const PLAIN: &str = "agent-message-delta-0.155.1.jsonl";
const COLLAB: &str = "collab-delegation-0.144.3.jsonl";

/// The id the daemon mints for a prompt it sends (and hands Codex as
/// `clientUserMessageId`).
pub(crate) fn daemon_id(item: &Value) -> String {
    format!("daemon-sent-{}", item["id"].as_str().unwrap())
}

fn user_text(item: &Value) -> String {
    item["content"]
        .as_array()
        .and_then(|blocks| blocks.iter().find_map(|b| b["text"].as_str()))
        .unwrap_or_default()
        .to_string()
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
            live.send_user(CHAT_ID, &user_text(item), &daemon_id(item));
            continue;
        }
        handle_notification(method, params, &sink, &mut state);
    }
    live.display(CHAT_ID, &codex_categories())
}

/// The child thread the collab recording delegates to.
const COLLAB_CHILD: &str = "019fafe0-42b0-7703-91ae-1900bf8f1805";

/// Both halves of `name`, with `agents` registered as sub-agents.
async fn both(name: &str, agents: &[(&str, &str)]) -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let recording = Recording::load(name);
    let dir = tempfile::tempdir().unwrap();
    let deps = registry(dir.path(), agents);
    (
        run_live(&recording, deps.clone()),
        run_history(&recording, deps).await,
    )
}

/// The named collab recording with its child read from the rollout Codex
/// wrote: the path history takes first when the registry names one.
async fn both_from_rollout() -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let recording = Recording::load(COLLAB);
    let dir = tempfile::tempdir().unwrap();
    let sessions = dir.path().join("sessions");
    std::fs::create_dir_all(&sessions).unwrap();
    let rollout = sessions.join(format!("rollout-2026-11-29T10-00-00-{COLLAB_CHILD}.jsonl"));
    std::fs::write(&rollout, recording.rollout(COLLAB_CHILD)).unwrap();
    let deps = registry_with_rollouts(
        dir.path(),
        &[(COLLAB_CHILD, "Kant")],
        &[(COLLAB_CHILD, &rollout)],
    );
    (
        run_live(&recording, deps.clone()),
        run_history_with(&recording, deps, Some(&sessions)).await,
    )
}

/// Agent turns compared whole, each sub-agent's steps untrimmed: the item
/// stream today's clients consume.
fn assert_stream_parity(live: &[DisplayMessage], history: &[DisplayMessage], what: &str) {
    let live = without_prompts(stream_turns(live, Level::Full));
    let history = without_prompts(stream_turns(history, Level::Full));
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

fn assert_parity(live: &[DisplayMessage], history: &[DisplayMessage], level: Level, what: &str) {
    let live = agent_turns(live, level);
    let history = agent_turns(history, level);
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
async fn a_plain_answer_turn_draws_the_same_live_and_from_history() {
    let (live, history) = both(PLAIN, &[]).await;
    assert_parity(
        &live,
        &history,
        Level::Structure,
        "codex plain turn, structure",
    );
}

#[tokio::test]
async fn a_plain_answer_turn_matches_field_for_field_live_and_from_history() {
    let (live, history) = both(PLAIN, &[]).await;
    assert_parity(&live, &history, Level::Full, "codex plain turn, full");
}

#[tokio::test]
async fn a_turns_prompt_keeps_its_id_live_and_from_history() {
    let (live, history) = both(PLAIN, &[]).await;
    let live = turns(&live, Level::Structure);
    let history = turns(&history, Level::Structure);
    assert_turns_eq(
        &live,
        &history,
        &format!(
            "codex prompt: live {:?} vs history {:?}",
            ids(&live),
            ids(&history)
        ),
    );
}

#[tokio::test]
async fn an_unregistered_sub_agent_turn_draws_the_same_live_and_from_history() {
    let (live, history) = both(COLLAB, &[]).await;
    assert_parity(
        &live,
        &history,
        Level::Structure,
        "codex sub-agent turn, structure",
    );
}

#[tokio::test]
async fn an_unregistered_sub_agent_turn_matches_field_for_field_live_and_from_history() {
    let (live, history) = both(COLLAB, &[]).await;
    assert_parity(&live, &history, Level::Full, "codex sub-agent turn, full");
}

#[tokio::test]
async fn a_named_sub_agent_turn_draws_the_same_live_and_from_history() {
    let (live, history) = both(COLLAB, &[(COLLAB_CHILD, "Kant")]).await;
    assert_parity(
        &live,
        &history,
        Level::Structure,
        "codex named sub-agent turn, structure",
    );
}

#[tokio::test]
async fn a_named_sub_agent_turn_matches_field_for_field_live_and_from_history() {
    let (live, history) = both(COLLAB, &[(COLLAB_CHILD, "Kant")]).await;
    assert_parity(
        &live,
        &history,
        Level::Full,
        "codex named sub-agent turn, full",
    );
}

/// Decision 4 (owner): a sub-agent card is titled by its spawn call's task
/// description, on both paths, whether or not the registry names the agent.
#[tokio::test]
async fn a_named_sub_agent_card_is_titled_by_its_task_live_and_from_history() {
    let (live, history) = both(COLLAB, &[(COLLAB_CHILD, "Kant")]).await;
    for (side, display) in [("live", &live), ("history", &history)] {
        let titles: Vec<String> = agent_turns(display, Level::Structure)
            .into_iter()
            .flatten()
            .filter_map(|item| match item {
                mainframe_acp::EncodedItem::ToolCall { id, title, .. }
                    if id == "tool:call_4Sektr7DEdLzGCaKGNEcUVl4" =>
                {
                    Some(title)
                }
                _ => None,
            })
            .collect();
        assert_eq!(titles, ["compute sum"], "{side}: card title");
    }
}

#[tokio::test]
async fn a_sub_agent_read_from_its_rollout_draws_the_same_live_and_from_history() {
    let (live, history) = both_from_rollout().await;
    assert_parity(
        &live,
        &history,
        Level::Structure,
        "codex rollout sub-agent turn, structure",
    );
}

#[tokio::test]
async fn a_sub_agent_read_from_its_rollout_matches_field_for_field_live_and_from_history() {
    let (live, history) = both_from_rollout().await;
    assert_parity(
        &live,
        &history,
        Level::Full,
        "codex rollout sub-agent turn, full",
    );
}

#[tokio::test]
async fn every_codex_scenario_streams_the_same_items_live_and_from_history() {
    let (live, history) = both(PLAIN, &[]).await;
    assert_stream_parity(&live, &history, "codex plain turn, item stream");
    let (live, history) = both(COLLAB, &[]).await;
    assert_stream_parity(&live, &history, "codex sub-agent turn, item stream");
    let (live, history) = both(COLLAB, &[(COLLAB_CHILD, "Kant")]).await;
    assert_stream_parity(&live, &history, "codex named sub-agent, item stream");
    let (live, history) = both_from_rollout().await;
    assert_stream_parity(&live, &history, "codex rollout sub-agent, item stream");
}

/// The rows a turn-rows client receives (turn id, origin, items) are the
/// same watched live and reopened (#467 PR 2).
#[tokio::test]
async fn turn_rows_are_the_same_live_and_from_history() {
    for (what, (live, history)) in [
        ("plain turn", both(PLAIN, &[]).await),
        (
            "named sub-agent turn",
            both(COLLAB, &[(COLLAB_CHILD, "Kant")]).await,
        ),
    ] {
        // Structure: the prompt's `messageMeta` is live-only (see
        // `assert_parity`, which leaves prompts out at the full level).
        let live = support::row_values(&live, Level::Structure);
        let history = support::row_values(&history, Level::Structure);
        assert!(!live.is_empty(), "{what}: no rows");
        assert_eq!(live, history, "codex {what}: rows differ (live vs history)");
    }
}
