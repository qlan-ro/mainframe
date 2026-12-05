//! `CodexSessionState` and its two small value types, kept apart from
//! `event_mapper.rs` to keep that file under the 300-line ceiling.

use std::collections::HashMap;
use std::sync::Arc;

use mainframe_background_tasks::tracker::BackgroundTaskTracker;

use crate::agent_message_partial::AgentMessagePartialState;
use crate::thread_registry::ThreadRegistryDeps;

/// The `{ id, text }` plan captured incrementally across a turn.
#[derive(Debug, Clone, PartialEq)]
pub struct CurrentTurnPlan {
    pub id: String,
    pub text: String,
}

/// Last token-usage snapshot, carried into the terminal `turn/completed` result.
#[derive(Debug, Clone, PartialEq)]
pub struct LastUsage {
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cache_read_input_tokens: Option<i64>,
}

/// A sub-agent delegation card, keyed by the child's Codex thread id.
#[derive(Debug, Clone, PartialEq)]
pub struct SubAgentCard {
    /// The parent CollabAgent tool_use id this card renders as.
    pub card_id: String,
    pub title: String,
    pub open: bool,
    pub resolved: bool,
    pub last_message: Option<String>,
}

/// Per-session mutable state driven by the notification stream (owned by the
/// session actor). Set/map fields are always-present, possibly empty collections.
#[derive(Debug, Default)]
pub struct CodexSessionState {
    pub maintenance: Arc<mainframe_adapter_api::compaction_state::CompactionState>,
    pub pending_idle_legacy: bool,
    pub maintenance_item_id: Option<String>,
    pub maintenance_turn_ids: std::collections::HashSet<String>,
    pub compact_item_ids: std::collections::HashSet<String>,
    pub thread_id: Option<String>,
    pub command_state: crate::command_state::CommandState,
    /// The model the app-server resolved on `thread/start`/`thread/resume` — the
    /// turn-start fallback (`turn_model::resolve_turn_model`) when the chat has no
    /// configured model.
    pub reported_model: Option<String>,
    pub current_turn_id: Option<String>,
    pub reconciled_inactive_turn: Option<String>,
    pub send_generation: u64,
    pub last_provider_activity_ms: i64,
    pub turn_start_pending: bool,
    pub running_tools: std::collections::HashSet<(String, String)>,
    pub current_turn_plan: Option<CurrentTurnPlan>,
    pub last_usage: Option<LastUsage>,
    /// The id `turn_model::resolve_turn_model` settled on for the current/last
    /// turn — the id whose window the context percentage divides by.
    pub resolved_turn_model: Option<String>,
    /// child thread id → delegation card.
    pub sub_agent_cards: HashMap<String, SubAgentCard>,
    pub raw_spawn_briefs: HashMap<String, String>,
    /// child thread id → spawn prompt (captured from `spawnAgent` items).
    pub spawn_prompts: HashMap<String, String>,
    /// Per-turn dedupe: compact-done already emitted (item or legacy `thread/compacted` path).
    pub compaction_emitted: bool,
    /// Registry DB override — `None` in production, `Some` in tests.
    pub registry_deps: Option<ThreadRegistryDeps>,
    /// The Mainframe chat id this session belongs to — the key
    /// `BackgroundTaskTracker` uses, not the CLI's own thread id.
    pub mainframe_chat_id: String,
    /// `None` when the session was built without a tracker (every existing test
    /// state, and the history/reload paths, which build their own states) — every
    /// activity hook then no-ops, which is also what keeps a resumed session from
    /// rehydrating rows for its sub-agents.
    pub background_tasks: Option<Arc<BackgroundTaskTracker>>,
    /// child thread id → its live tracker task id. Presence means "a row is live".
    pub agent_task_ids: HashMap<String, String>,
    pub agent_task_names: HashMap<String, String>,
    /// Child threads still working, kept past the parent turn (`child_work`).
    pub busy_children: std::collections::HashSet<String>,
    /// Unified-exec terminals still running, by item id (`child_work`).
    pub live_terminals: std::collections::HashSet<String>,
    /// Threads seen working before a card made them children (`child_work`).
    pub unowned_busy_threads: std::collections::HashSet<String>,
    /// A thread's work went unrecorded because `unowned_busy_threads` was
    /// full, so a child adopted without a record may still be busy.
    pub unowned_overflowed: bool,
    /// Children adopted without a record after an overflow, whose status the
    /// session asks the server for (`child_work::reconcile_status`), each
    /// with its read's generation.
    pub children_to_reconcile: Vec<(String, u64)>,
    /// Child → generation of its status read in flight; a lifecycle event for
    /// the child removes it, so the older reply is discarded.
    pub status_reads: HashMap<String, u64>,
    pub status_read_seq: u64,
    /// The parent's own in-flight `item/agentMessage/delta`
    /// accumulation, fed to `SessionSink::on_message_partial`.
    pub agent_message_partial: AgentMessagePartialState,
    pub presentation: crate::transcript_presentation::PresentationStateByThread,
    /// The parent thread's last started item, as `(turn id, item id)`: where
    /// a question asked now sits in its turn (`question_log`).
    pub last_started_item: Option<(String, String)>,
}

impl CodexSessionState {
    pub(crate) fn blocks_idle_offload(&self) -> bool {
        self.turn_start_pending
            || self.current_turn_id.is_some()
            || !self.maintenance.ready()
            || !self.agent_task_ids.is_empty()
            || self
                .sub_agent_cards
                .values()
                .any(|card| card.open && !card.resolved)
            || self
                .background_tasks
                .as_ref()
                .is_some_and(|tracker| !tracker.list_live(&self.mainframe_chat_id).is_empty())
    }

    pub fn card_for_thread(&self, tid: &str) -> Option<&SubAgentCard> {
        self.sub_agent_cards.get(tid)
    }

    /// Released on kill and process exit (`session.rs`): in-flight
    /// command/partial-message state that must not leak into the next turn
    /// or session. `interrupt` deliberately does not call this — its own
    /// `turn/completed { status: "interrupted" }` clears it, and clearing
    /// early would let a late delta from the same turn restart the text
    /// mid-message.
    pub fn clear_transient(&mut self) {
        self.turn_start_pending = false;
        self.running_tools.clear();
        self.maintenance.finish(false);
        self.presentation.clear();
        self.command_state.clear();
        self.agent_message_partial.clear();
        self.busy_children.clear();
        self.live_terminals.clear();
        self.unowned_busy_threads.clear();
        self.unowned_overflowed = false;
        self.children_to_reconcile.clear();
        self.status_reads.clear();
    }

    pub fn open_card_ids(&self) -> Vec<String> {
        self.sub_agent_cards
            .values()
            .filter(|c| c.open)
            .map(|c| c.card_id.clone())
            .collect()
    }

    pub fn thread_for_card(&self, card_id: &str) -> Option<String> {
        self.sub_agent_cards
            .iter()
            .find(|(_, card)| card.card_id == card_id)
            .map(|(tid, _)| tid.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(card_id: &str, open: bool) -> SubAgentCard {
        SubAgentCard {
            card_id: card_id.to_string(),
            title: "Maxwell".to_string(),
            open,
            resolved: false,
            last_message: None,
        }
    }

    #[test]
    fn card_for_thread_finds_the_card_keyed_by_thread_id() {
        let mut state = CodexSessionState::default();
        state
            .sub_agent_cards
            .insert("t1".to_string(), card("c1", true));
        assert_eq!(
            state.card_for_thread("t1").map(|c| &c.card_id),
            Some(&"c1".to_string())
        );
        assert_eq!(state.card_for_thread("missing"), None);
    }

    #[test]
    fn open_card_ids_returns_only_open_cards() {
        let mut state = CodexSessionState::default();
        state
            .sub_agent_cards
            .insert("t1".to_string(), card("c1", true));
        state
            .sub_agent_cards
            .insert("t2".to_string(), card("c2", false));
        assert_eq!(state.open_card_ids(), vec!["c1".to_string()]);
    }

    #[test]
    fn thread_for_card_reverse_looks_up_the_thread_id() {
        let mut state = CodexSessionState::default();
        state
            .sub_agent_cards
            .insert("t1".to_string(), card("c1", true));
        assert_eq!(state.thread_for_card("c1"), Some("t1".to_string()));
        assert_eq!(state.thread_for_card("missing"), None);
    }
}
