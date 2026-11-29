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
//! History's sub-agent metadata lookup reads the default
//! `~/.codex/state_5.sqlite` (no injection seam on the history path); the
//! fixture's thread ids are not expected there, so it finds nothing and reads
//! each child through `thread/read` like any unregistered child.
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

use codex_history::{Recording, run_history};
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_adapter_codex::thread_registry::ThreadRegistryDeps;
use mainframe_types::display::DisplayMessage;
use serde_json::Value;
use support::{Level, LiveChat, agent_turns, assert_turns_eq, codex_categories, ids, turns};

const CHAT_ID: &str = "chat-turn-parity";
const PLAIN: &str = "agent-message-delta-0.155.1.jsonl";
const COLLAB: &str = "collab-delegation-0.144.3.jsonl";

/// The daemon mints its own id for a prompt it sends; Codex never sees it.
fn daemon_id(item: &Value) -> String {
    format!("daemon-sent-{}", item["id"].as_str().unwrap())
}

fn user_text(item: &Value) -> String {
    item["content"]
        .as_array()
        .and_then(|blocks| blocks.iter().find_map(|b| b["text"].as_str()))
        .unwrap_or_default()
        .to_string()
}

fn run_live(recording: &Recording) -> Vec<DisplayMessage> {
    let live = LiveChat::new(codex_categories());
    let sink = live.handler.build_sink(CHAT_ID, Some("session".into()));
    let registry = tempfile::tempdir().unwrap();
    let mut state = CodexSessionState {
        registry_deps: Some(ThreadRegistryDeps {
            db_path: Some(registry.path().join("absent.sqlite")),
        }),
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

async fn both(name: &str) -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let recording = Recording::load(name);
    (run_live(&recording), run_history(&recording).await)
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
    let (live, history) = both(PLAIN).await;
    assert_parity(
        &live,
        &history,
        Level::Structure,
        "codex plain turn, structure",
    );
}

#[tokio::test]
async fn a_plain_answer_turn_matches_field_for_field_live_and_from_history() {
    let (live, history) = both(PLAIN).await;
    assert_parity(&live, &history, Level::Full, "codex plain turn, full");
}

#[tokio::test]
#[ignore = "#467: Codex user prompts differ by id: live keeps the daemon's id, history the Codex userMessage item id (no clientId round trip)"]
async fn a_turns_prompt_keeps_its_id_live_and_from_history() {
    let (live, history) = both(PLAIN).await;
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
#[ignore = "#467: the CollabAgent card's title and description differ: live takes the spawn call's description (\"compute sum\"), history the child's agent nickname (\"Kant\"); two card engines (collab_card.rs vs history_collab.rs)"]
async fn a_sub_agent_turn_draws_the_same_live_and_from_history() {
    let (live, history) = both(COLLAB).await;
    assert_parity(
        &live,
        &history,
        Level::Structure,
        "codex sub-agent turn, structure",
    );
}

#[tokio::test]
#[ignore = "#467: as above, and only the live card carries presentationSources (turn id, phase, timing); history's card has none"]
async fn a_sub_agent_turn_matches_field_for_field_live_and_from_history() {
    let (live, history) = both(COLLAB).await;
    assert_parity(&live, &history, Level::Full, "codex sub-agent turn, full");
}
