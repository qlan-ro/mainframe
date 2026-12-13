//! Each root session's outbound frames pass through its child projection
//! here, under one lock held through the send, so the projection sees them in
//! wire order: live frames, a resume's replay and a redelivered request alike
//! (`mainframe_acp::children`).

use mainframe_acp::EncodedItem;
use mainframe_acp::children::{ChildProjection, ScopedUpdate};
use mainframe_types::acp::update::{SessionUpdate, UpdateSessionNotification};
use mainframe_types::sync::LockExt as _;

use super::FacadeConnection;

impl FacadeConnection {
    fn with_children<R>(&self, chat_id: &str, apply: impl FnOnce(&mut ChildProjection) -> R) -> R {
        let mut projections = self.children.lock_recover();
        let projection = projections
            .entry(chat_id.to_string())
            .or_insert_with(|| ChildProjection::new(chat_id));
        apply(projection)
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

    /// A resume starts over: the client drops what it held of the children.
    pub(crate) fn reset_children(&self, chat_id: &str, containers: &[Vec<EncodedItem>]) {
        self.with_children(chat_id, |children| children.reset(containers));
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
