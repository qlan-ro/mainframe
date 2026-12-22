//! Each root session's outbound frames pass through its child projection
//! here, under one lock held through the send, so the projection sees them in
//! wire order: live frames, a resume's replay and a redelivered request alike
//! (`mainframe_acp::children`).

use mainframe_acp::EncodedItem;
use mainframe_acp::children::{
    CancelTarget, ChildProjection, ScopedUpdate, WorkFact, WorkSeed, root_of,
};
use mainframe_types::acp::update::{Notice, SessionUpdate, UpdateSessionNotification};
use mainframe_types::sync::LockExt as _;

use super::{FacadeConnection, SessionSlot};

impl FacadeConnection {
    fn with_children<R>(&self, chat_id: &str, apply: impl FnOnce(&mut ChildProjection) -> R) -> R {
        let mut projections = self.children.lock_recover();
        let projection = projections.entry(chat_id.to_string()).or_insert_with(|| {
            let mut projection = ChildProjection::new(chat_id);
            if self.reports_background() {
                projection.report_background();
            }
            projection
        });
        apply(projection)
    }

    /// A fact about the chat's background work, as the frames it means here.
    pub(super) fn send_work(&self, chat_id: &str, fact: WorkFact) {
        self.with_children(chat_id, |children| {
            self.send_scoped(children.on_work(fact));
        });
    }

    /// The gate `rpc_id` closed: the child that asked goes on, unless it
    /// still waits on another.
    pub(super) fn send_settled(&self, chat_id: &str, rpc_id: &str) {
        self.with_children(chat_id, |children| {
            self.send_scoped(children.on_settled(rpc_id));
        });
    }

    /// The task to stop for a client's cancel of `target` on `session_id`.
    pub(crate) fn cancel_target(
        &self,
        chat_id: &str,
        session_id: &str,
        target: CancelTarget<'_>,
    ) -> Option<String> {
        self.with_children(chat_id, |children| {
            children.cancel_target(session_id, target)
        })
    }

    /// Send one update of `chat_id`, and the child frames it implies, each on
    /// its own session.
    pub(super) fn send_projected(&self, chat_id: &str, update: SessionUpdate) {
        self.with_children(chat_id, |children| {
            self.send_scoped(children.project(update));
        });
    }

    /// Send a serialized frame of `chat_id`. A request for a child's tool call
    /// goes out on the child, after the updates it depends on.
    pub(crate) fn send_request(&self, chat_id: &str, payload: String) {
        self.with_children(chat_id, |children| {
            let (before, payload) = children.scope_request(payload);
            self.send_scoped(before);
            self.send_frame(payload);
        });
    }

    /// A resume starts over: the client drops what it held of the children,
    /// and learns the running work with the current state.
    pub(crate) fn reset_children(
        &self,
        chat_id: &str,
        containers: &[Vec<EncodedItem>],
        work: WorkSeed,
    ) {
        self.with_children(chat_id, |children| {
            children.reset(containers);
            children.seed_work(work);
        });
    }

    pub(crate) fn begin_child_replay(&self, chat_id: &str) {
        self.with_children(chat_id, ChildProjection::begin_replay);
    }

    /// Replayed updates that go out inside a root-scoped extension payload.
    pub(super) fn note_replayed(&self, chat_id: &str, updates: &[SessionUpdate]) {
        self.with_children(chat_id, |children| children.note_replayed(updates));
    }

    /// Announcements still owed and each replayed child's `replay_complete`,
    /// before the root's own.
    pub(crate) fn finish_child_replay(&self, chat_id: &str) {
        self.with_children(chat_id, |children| {
            self.send_scoped(children.finish_replay());
        });
    }

    /// A notice about `session_id` for this client alone, while the session
    /// is active and announced here. Notices are live only, so one that
    /// meets a resume in flight is dropped.
    pub(crate) fn send_notice(&self, session_id: &str, notice: Notice) {
        let chat_id = root_of(session_id);
        let sessions = self.locked_sessions();
        let live = matches!(sessions.get(chat_id), Some(SessionSlot::Live(_)));
        if !live || !self.is_active(chat_id) {
            return;
        }
        self.with_children(chat_id, |children| {
            if children.is_announced(session_id) {
                let update = SessionUpdate::Notice(notice);
                self.send_scoped(vec![ScopedUpdate {
                    session_id: session_id.to_string(),
                    update,
                }]);
            }
        });
        drop(sessions);
    }

    pub(super) fn forget_children(&self, chat_id: &str) {
        self.children.lock_recover().remove(chat_id);
    }

    fn send_scoped(&self, frames: Vec<ScopedUpdate>) {
        for ScopedUpdate { session_id, update } in frames {
            self.send_json(&mainframe_acp::rpc::notification(
                "session/update",
                UpdateSessionNotification {
                    session_id,
                    update,
                    meta: None,
                },
            ));
        }
    }
}

#[cfg(test)]
#[path = "children_tests.rs"]
mod tests;
