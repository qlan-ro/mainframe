//! Which waiting requests clients are shown. The turn's own requests form one
//! lane and each task running apart from it another, and the oldest request
//! of every lane is raised. So the turn never waits behind a background
//! task's request, nor one task behind another's, and a request the turn
//! waits on is always on screen.

use std::collections::HashSet;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::ChatMessage;
use mainframe_types::sync::LockExt as _;

use super::ChatShared;
use crate::chat_surface::ChatSurfaceEvent;

impl ChatShared {
    /// Raise each waiting request that heads its lane and was not raised
    /// yet, oldest first: each one's push, and its `GateRaised`.
    pub(crate) fn raise_due(self: &Arc<Self>, chat_id: &str) -> Vec<ChatSurfaceEvent> {
        let (pending, raised) = {
            let permissions = self.permissions.lock_recover();
            let pending = permissions.pending(chat_id);
            let raised: HashSet<String> = pending
                .iter()
                .map(|request| request.request_id.clone())
                .filter(|id| permissions.is_raised(chat_id, id))
                .collect();
            (pending, raised)
        };
        self.remember_asked(chat_id);
        let lanes = self.task_lanes(chat_id, &pending);
        let mut heads = HashSet::new();
        let due: Vec<&ControlRequest> = pending
            .iter()
            .filter(|request| heads.insert(lanes.get(&request.request_id)))
            .filter(|request| !raised.contains(&request.request_id))
            .collect();
        if due.is_empty() {
            return Vec::new();
        }
        let due: Vec<ControlRequest> = {
            let mut permissions = self.permissions.lock_recover();
            due.into_iter()
                .filter(|request| permissions.mark_raised(chat_id, &request.request_id))
                .cloned()
                .collect()
        };
        self.time_questions(chat_id, super::now_ms());
        due.into_iter()
            .map(|request| {
                self.permission_push(chat_id, &request);
                ChatSurfaceEvent::GateRaised {
                    chat_id: chat_id.to_owned(),
                    background: lanes.contains_key(&request.request_id),
                    request,
                }
            })
            .collect()
    }

    pub(crate) fn end_restored_requests(self: &Arc<Self>, chat_id: &str) -> Vec<ChatSurfaceEvent> {
        let ended = self.permissions.lock_recover().end_restored(chat_id);
        if ended.is_empty() {
            return Vec::new();
        }
        let chat = chat_id.to_owned();
        let resolved = ended
            .into_iter()
            .map(|request_id| ChatSurfaceEvent::GateResolved {
                chat_id: chat.clone(),
                request_id,
            });
        resolved.chain(self.raise_due(chat_id)).collect()
    }

    /// Stores which calls wait for the person. An app that is closing answers
    /// nothing, so what waited then still waits after it.
    pub(crate) fn remember_asked(&self, chat_id: &str) {
        /// Held from the read to the write, so an older list never lands last.
        static STORING: Mutex<()> = Mutex::new(());
        let _storing = STORING.lock_recover();
        if self.stopping.load(Ordering::SeqCst) {
            return;
        }
        let pending = self.permissions.lock_recover().pending(chat_id);
        let calls: Vec<String> = pending.into_iter().map(|r| r.tool_use_id).collect();
        storage_event!(self, Some(chat_id); self.deps.set_asked_calls(chat_id, &calls));
    }

    pub(crate) fn asked_calls(&self, chat_id: &str) -> Vec<String> {
        storage_event!(self, Some(chat_id); self.deps.asked_calls(chat_id), Vec::new())
    }

    /// Whether a plan waits for the person, which queued prompts do not overtake.
    pub(crate) fn plan_waits(&self, chat_id: &str) -> bool {
        let pending = self.permissions.lock_recover().pending(chat_id);
        pending
            .iter()
            .any(|request| request.tool_name == "ExitPlanMode")
    }

    /// Asks again what `messages`, the history of a chat with no live
    /// session, leave waiting for the person.
    pub(crate) fn restore_request(&self, chat_id: &str, messages: &[ChatMessage]) {
        let asked = self.asked_calls(chat_id);
        let mut permissions = self.permissions.lock_recover();
        permissions.restore_pending_permission(chat_id, messages, &asked);
    }

    /// Whether the turn waits on a request of its own: one still waiting, or
    /// one a Stop in flight holds while it decides.
    pub(crate) fn turn_waits(&self, chat_id: &str) -> bool {
        let (pending, held) = {
            let permissions = self.permissions.lock_recover();
            (
                permissions.pending(chat_id),
                permissions.holds_stop(chat_id),
            )
        };
        if held {
            return true;
        }
        let apart = self.task_lanes(chat_id, &pending);
        pending
            .iter()
            .any(|request| !apart.contains_key(&request.request_id))
    }

    /// What clients learn once the requests waiting on `chat_id` changed:
    /// each one that now heads its lane, and, while the turn goes on, that
    /// it runs again once it waits on none of its own.
    pub(crate) fn gates_changed(
        self: &Arc<Self>,
        chat_id: &str,
        turn_goes_on: bool,
    ) -> Vec<ChatSurfaceEvent> {
        let mut events = self.raise_due(chat_id);
        if turn_goes_on && !self.turn_waits(chat_id) {
            events.push(ChatSurfaceEvent::ForegroundResumed {
                chat_id: chat_id.to_owned(),
            });
        }
        events
    }

    /// The one request to show where only one fits: the oldest the turn
    /// waits on, else the oldest of all.
    pub(crate) fn first_gate(&self, chat_id: &str) -> Option<ControlRequest> {
        let raised = self.permissions.lock_recover().raised(chat_id);
        let apart = self.task_lanes(chat_id, &raised);
        let own = raised
            .iter()
            .position(|request| !apart.contains_key(&request.request_id));
        raised.into_iter().nth(own.unwrap_or(0))
    }
}
