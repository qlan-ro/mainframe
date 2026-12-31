use std::sync::{Arc, Mutex};

use mainframe_types::sync::LockExt as _;

use mainframe_adapter_api::AdapterSession;
use mainframe_types::adapter::{ContextBreakdown, SessionSpawnOptions};
use mainframe_types::chat::{Chat, ResolvedTuning};
use mainframe_types::command::ProviderCommand;

/// The chat's session while its process runs. A session reports to its chat while it holds its
/// own lock, so never ask it anything under the chat's lock: each would wait for the other.
pub(crate) fn running_session(cell: &Mutex<ActiveChat>) -> Option<Arc<dyn AdapterSession>> {
    let session = cell.lock_recover().session.clone();
    session.filter(|session| session.is_spawned())
}

/// In-memory record for a chat the manager is tracking: the per-chat value of
/// the shared `Registry` map, each behind its own lock.
#[derive(Clone)]
pub struct ActiveChat {
    pub chat: Chat,
    pub(crate) expected_exit: Option<(String, bool)>,
    pub session: Option<Arc<dyn AdapterSession>>,
    /// Wall-clock ms at the moment the current turn was dispatched to the CLI;
    /// read back in `on_result` to compute `turnDurationMs`.
    pub turn_started_at: Option<i64>,
    pub real_run_generation: Option<String>,
    /// Wall-clock ms at which the daemon first observed the current turn
    /// running: stamped once when the turn starts (a send, a dequeued prompt,
    /// or the CLI starting a turn by itself) and cleared when it goes idle.
    /// This is the value `state_update: running` publishes as `startedAtMs`,
    /// so it is distinct from `turn_started_at`, which is stamped at prompt
    /// acceptance (also while a turn is already running or the prompt is only
    /// queued) and consumed by the turn-duration message.
    pub running_since_ms: Option<i64>,
    /// In-memory "last used" clock, stamped at insertion and bumped by
    /// `ChatLifecycleManager::touch` on every use (load, start, send begin/end,
    /// history release, a config read). Never derived from the persisted chat's
    /// own timestamps, so a freshly created or loaded cell never inherits an
    /// old chat's age. Spawned-session idle eligibility still comes from
    /// `session.last_activity_at` (`idle_scanner::idle_since`); this
    /// field is what makes a SESSION-LESS cell (never spawned, a failed spawn,
    /// or a REST `/resume` that never started) eligible for idle offload at
    /// all.
    pub last_used_at: i64,
    /// The adapter's last context breakdown (`get_context_usage` after a
    /// turn), served on request to the composer's context card. Memory only:
    /// a reload or an offloaded cell shows totals without it.
    pub context_breakdown: Option<ContextBreakdown>,
    pub(crate) last_viewed_at: Option<i64>,
    /// The slash commands a session's runtime last reported.
    pub provider_commands: Option<ProviderCatalog>,
    /// The provider's named default the live session started on in place of a stored model.
    pub(crate) inherited_model: Option<String>,
    /// What the session was started with or last switched to; see `ChatManager::running_tuning`.
    pub(crate) tuning: Option<ResolvedTuning>,
    /// The live session, or the next one, can read and nothing else.
    pub(crate) read_only: bool,
    /// The daemon stopped the session mid-turn, and none has started since.
    pub(crate) cut_short: bool,
}

/// A runtime's slash commands and the session that reported them.
#[derive(Debug, Clone, PartialEq)]
pub struct ProviderCatalog {
    pub session_id: String,
    pub commands: Vec<ProviderCommand>,
}

impl ActiveChat {
    /// Construct a cell stamped with the current time as its `last_used_at`
    /// clock. Every production insertion point (`create_chat`, `do_load_chat`,
    /// the fork insert) must go through this rather than a bare struct literal,
    /// so a newly created or loaded chat is never immediately idle-eligible.
    pub fn new(chat: Chat, session: Option<Arc<dyn AdapterSession>>) -> Self {
        Self {
            chat,
            session,
            expected_exit: None,
            turn_started_at: None,
            real_run_generation: None,
            running_since_ms: None,
            last_used_at: now_ms(),
            context_breakdown: None,
            last_viewed_at: None,
            provider_commands: None,
            inherited_model: None,
            tuning: None,
            read_only: false,
            cut_short: false,
        }
    }

    /// Records what a starting session is given; `inherits` when the chat names no model.
    pub(crate) fn starting_on(&mut self, options: &SessionSpawnOptions, inherits: bool) {
        self.inherited_model = options.model.clone().filter(|_| inherits);
        self.tuning.clone_from(&options.tuning);
        self.cut_short = false;
    }

    /// The live cell's half of `chats_clear_session`.
    pub(crate) fn clear_session(&mut self) {
        self.chat.vendor_session_id = None;
        self.chat.session_file_path = None;
        self.chat.transcript_missing = Some(false);
        self.chat.last_context_tokens_input = 0;
        self.chat.last_context_total_tokens = None;
        self.chat.last_context_max_tokens = None;
        self.context_breakdown = None;
    }
}

use mainframe_types::time::now_ms;

pub(crate) async fn kill_expected(
    cell: &Mutex<ActiveChat>,
    session: &dyn AdapterSession,
    continues_turn: bool,
) -> Result<(), mainframe_adapter_api::AdapterError> {
    let expected = (session.id().to_owned(), continues_turn);
    cell.lock_recover().expected_exit = Some(expected.clone());
    let result = session.kill().await;
    if result.is_err() {
        let mut active = cell.lock_recover();
        if active.expected_exit.as_ref() == Some(&expected) {
            active.expected_exit = None;
        }
    }
    result
}
