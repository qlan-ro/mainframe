//! Standard `compaction_update` frames for the compaction a chat runs, and
//! the `notice` frames it raises. The completed compaction is the transcript's
//! boundary marker, so only the running state and an end without a boundary
//! go out here. Neither enters the revision log, so a replay never repeats them.

use mainframe_acp::compaction::live_update;
use mainframe_chat::chat_surface::{CompactionEnd, CompactionPhase, TurnStopReason};
use mainframe_types::acp::update::{
    CompactionStatus, Notice, SessionUpdate, UpdateSessionNotification,
};

use super::super::facade_conn::StreamOp;
use super::FacadeHub;

impl FacadeHub {
    /// The running compaction, restated to a session a resume just seeded.
    pub(crate) fn running_compaction(&self, chat_id: &str) -> Option<SessionUpdate> {
        let id = self.compacting.get(chat_id)?;
        Some(live_update(&id, CompactionStatus::InProgress))
    }

    pub(super) fn handle_compaction(&self, chat_id: &str, phase: CompactionPhase) {
        match phase {
            CompactionPhase::Started { id } => {
                let previous = self.compacting.insert(chat_id.to_owned(), id.clone());
                if let Some(previous) = previous.filter(|previous| *previous != id) {
                    self.end_compaction(chat_id, &previous, CompactionStatus::Failed);
                }
                let update = live_update(&id, CompactionStatus::InProgress);
                if let Some(payload) = update_payload(chat_id, update) {
                    self.apply_stream_op(chat_id, StreamOp::Progress(payload));
                }
            }
            CompactionPhase::Completed { id } => {
                let live = self.compacting.remove(chat_id).map(|(_, live)| live);
                if let Some(live) = live.filter(|live| Some(live) != id.as_ref()) {
                    self.end_compaction(chat_id, &live, CompactionStatus::Failed);
                }
                self.reset_revision_epoch(chat_id);
            }
            CompactionPhase::Ended { id, end } => {
                if self
                    .compacting
                    .remove_if(chat_id, |_, live| *live == id)
                    .is_some()
                {
                    let status = match end {
                        CompactionEnd::Failed => CompactionStatus::Failed,
                        CompactionEnd::Cancelled => CompactionStatus::Cancelled,
                    };
                    self.end_compaction(chat_id, &id, status);
                }
            }
        }
    }

    /// A turn that ends with its compaction still running ends that compaction.
    pub(super) fn finish_compaction(&self, chat_id: &str, reason: TurnStopReason) {
        if let Some((_, id)) = self.compacting.remove(chat_id) {
            let status = match reason {
                TurnStopReason::Cancelled => CompactionStatus::Cancelled,
                _ => CompactionStatus::Failed,
            };
            self.end_compaction(chat_id, &id, status);
        }
    }

    /// A cursor taken while the compaction ran would resume without its end.
    fn end_compaction(&self, chat_id: &str, id: &str, status: CompactionStatus) {
        self.reset_revision_epoch(chat_id);
        self.push_update(chat_id, live_update(id, status));
    }

    pub(super) fn handle_notice(&self, chat_id: &str, notice: Notice) {
        self.push_update(chat_id, SessionUpdate::Notice(notice));
    }

    fn push_update(&self, chat_id: &str, update: SessionUpdate) {
        if let Some(payload) = update_payload(chat_id, update) {
            let op = StreamOp::Raw {
                payload,
                gate_rpc_id: None,
            };
            self.apply_stream_op(chat_id, op);
        }
    }
}

fn update_payload(chat_id: &str, update: SessionUpdate) -> Option<String> {
    let params = UpdateSessionNotification {
        session_id: chat_id.to_owned(),
        update,
        meta: None,
    };
    let note = mainframe_acp::rpc::notification("session/update", params);
    serde_json::to_string(&note)
        .inspect_err(
            |error| tracing::warn!(%error, chat_id, "could not serialize a session update"),
        )
        .ok()
}
