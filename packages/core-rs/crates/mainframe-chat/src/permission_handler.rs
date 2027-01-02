//! The permission handler. The answer path itself lives in `respond.rs`
//! (guards + dispatch) and `branches.rs` (what each outcome does); this file
//! owns the handler's state and the pending-gate lookups.

use mainframe_types::sync::LockExt as _;
use std::sync::{Arc, Mutex};

use mainframe_types::adapter::{ControlRequest, ControlResponse};

use crate::chat_manager::ChatShared;
use crate::event_handler::EventHandler;
use crate::lifecycle_manager::ChatLifecycleManager;
use crate::plan_mode_actions::ChatPlanModeCtx;
use crate::plan_mode_handler::PlanModeHandler;
use crate::types::ActiveChat;

mod branches;
mod error;
mod notice;
mod refusals;
mod respond;

pub use error::PermissionError;

pub struct ChatPermissionHandler {
    answers: mainframe_runtime::sync::KeyedMutex,
    shared: Arc<ChatShared>,
    /// Display revisions for an answer's text, and the surface it drives.
    event_handler: Arc<EventHandler>,
    /// Starts a chat that has no live session to answer the gate on.
    lifecycle: Arc<ChatLifecycleManager>,
    /// Plan-mode delegation for `ExitPlanMode` approvals.
    plan_mode: Arc<PlanModeHandler<ChatPlanModeCtx>>,
}

fn is_exit_plan_mode(response: &ControlResponse) -> bool {
    response.tool_name.as_deref() == Some("ExitPlanMode")
}

impl ChatPermissionHandler {
    pub(crate) fn new(
        shared: Arc<ChatShared>,
        event_handler: Arc<EventHandler>,
        lifecycle: Arc<ChatLifecycleManager>,
        plan_mode: Arc<PlanModeHandler<ChatPlanModeCtx>>,
    ) -> Self {
        Self {
            answers: Default::default(),
            shared,
            event_handler,
            lifecycle,
            plan_mode,
        }
    }

    fn has_pending(&self, chat_id: &str) -> bool {
        self.shared.permissions.lock_recover().has_pending(chat_id)
    }

    fn session_spawned(cell: &Arc<Mutex<ActiveChat>>) -> bool {
        crate::types::running_session(cell).is_some()
    }

    pub async fn get_pending_permission(&self, chat_id: &str) -> Option<ControlRequest> {
        self.shared.first_gate(chat_id)
    }

    /// Every request clients are shown, oldest first, as already known: no
    /// transcript load. For callers that just loaded the history themselves —
    /// `get_messages` restores a pending permission from it, so a second load
    /// would only repeat that work (a cold chat's whole JSONL, twice per resume).
    pub(crate) fn pending_permissions_as_known(&self, chat_id: &str) -> Vec<ControlRequest> {
        self.shared.permissions.lock_recover().raised(chat_id)
    }

    pub fn has_pending_permission(&self, chat_id: &str) -> bool {
        self.has_pending(chat_id)
    }
}

#[cfg(test)]
mod cancelled_guard_tests;
