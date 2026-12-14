//! The first resume window for a chat nothing has cached, built from the
//! adapter's newest history pages instead of its whole transcript.
//!
//! It answers the way a persisted tail does: the window's containers and
//! `has_more`, with the revision log left unseeded. The caller's usual
//! follow-up (`complete_history`) loads the chat in full, so the first page
//! request or live event seeds the log from the real list, as after a tail.
//! The window is never persisted as a tail: it was built from a partial list.
//!
//! Its turn stamps link only what its pages held: a task result whose card
//! sits before the window is stamped unlinked and shows as its own row, as
//! the desktop shows a result whose card it has not loaded. Once the full
//! history loads, [`FacadeHub::restamp_window`] re-sends every attached client
//! the items whose stamp the whole history changes. Its ordinals count the
//! partial list, so the replay says so (`ResumeReplay::partial_list`): each
//! stream it seeds is rebased onto the whole history by the re-stamp, or by
//! whichever page or live revision reaches it first. Pages are never read back
//! to find a card: an orphaned result (its launch cleared, forked away or
//! compacted) would read every page before the first reply.

use mainframe_acp::resume::persisted::PreparedHistoryTail;
use mainframe_acp::resume::{BoxFuture, ResumePort, ResumeSnapshot};
use mainframe_acp::{
    ResumeOptions, ResumeReplay, dispatch_resume_with, history_window, turn_window,
};
use mainframe_chat::chat_manager::ChatManager;
use mainframe_types::acp::extensions::RevisionCursor;
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, JsonRpcResponse};
use mainframe_types::acp::session::ResumeSessionRequest;
use mainframe_types::display::DisplayMessage;

use super::super::facade_conn::StreamOp;
use super::fanout::deliver_op;
use super::history_tail::first_window;
use super::{FacadeHub, now_ms};

/// Fresh snapshots a re-stamp takes when a live revision keeps landing
/// between its read and its delivery, before it asks the clients to resync.
const RESTAMP_ATTEMPTS: usize = 3;

/// Containers a window can pull in beyond its size: the start snaps back over
/// up to 8 to land on a user message.
const SNAP_MARGIN: usize = 9;

/// Adapter turns asked for per page, as on a window by containers.
const PAGE_TURNS: usize = 16;

/// Serves a fixed list as the chat's history, idle.
struct WindowPort(Vec<DisplayMessage>);

impl ResumePort for WindowPort {
    fn resume_snapshot<'a>(&'a self, _session_id: &'a str) -> BoxFuture<'a, ResumeSnapshot> {
        Box::pin(async move {
            ResumeSnapshot {
                messages: self.0.clone(),
                streaming: None,
                pending: Vec::new(),
            }
        })
    }

    fn is_running(&self, _session_id: &str) -> bool {
        false
    }
}

impl FacadeHub {
    pub(crate) async fn adapter_window_resume(
        &self,
        manager: &ChatManager,
        request: &JsonRpcRequest,
        options: ResumeOptions,
        cursor: Option<&RevisionCursor>,
    ) -> Option<(JsonRpcResponse, ResumeReplay)> {
        let (chat_id, _) = first_window(request, options)?;
        let resume: ResumeSessionRequest = serde_json::from_value(request.params.clone()?).ok()?;
        let window = history_window::parse_window(resume.meta.as_ref()).ok()?;
        let found = match window.turns {
            // The newest `turns` turns, each opened by its own start, so a
            // partial list holding that many starts holds the whole window.
            Some(turns) => {
                let turns = turn_window::turn_count(turns);
                manager
                    .adapter_first_window_by(&chat_id, turns.max(PAGE_TURNS), &move |messages| {
                        turn_window::TurnIndex::new(messages).count() >= turns
                    })
                    .await?
            }
            None => {
                let wanted = history_window::page_size(window.containers) + SNAP_MARGIN;
                manager.adapter_first_window(&chat_id, wanted).await?
            }
        };
        // The list is partial, so it must not seed any revision log.
        let (response, replay) =
            dispatch_resume_with(request.clone(), &WindowPort(found.messages), None, options).await;
        let tail =
            PreparedHistoryTail::capture(&response, &replay)?.with_older_history(found.has_older);
        tracing::info!(chat_id, "answered the first window from adapter pages");
        let (response, mut replay) = tail.replay(request.id.clone(), cursor);
        replay.partial_list = true;
        Some((response, replay))
    }
}

impl FacadeHub {
    /// Behind a first window read from adapter pages, once the chat's history
    /// has loaded in full: re-sends each attached client the items whose turn
    /// stamp the whole history changes (a task result whose card sat before
    /// the window gains its link). The window's content already matched the
    /// full history, or the load asked for a resync; its ordinals move with
    /// the re-stamp (`SessionStream::restamp_held`), in order with the pages
    /// and revisions each connection applies under its session lock.
    ///
    /// The encoding is delivered only if no live revision reached the hub
    /// since its snapshot, checked under each connection's session lock, so a
    /// revision's frames always land after it and carry the newer stamps.
    /// Otherwise it reads again; a chat that keeps changing gets a resync.
    pub(crate) async fn restamp_window(&self, manager: &ChatManager, chat_id: &str) {
        for _ in 0..RESTAMP_ATTEMPTS {
            if self.attached_connections(chat_id).is_empty() {
                return;
            }
            let seen = self.live_turns.last_revision(chat_id);
            let snapshot = manager.get_resume_snapshot(chat_id).await;
            if snapshot.messages.is_empty() {
                return;
            }
            let encoded = tokio::task::spawn_blocking(move || {
                mainframe_acp::encoder::encode_containers(&snapshot.messages, snapshot.streaming)
            })
            .await;
            let Ok(containers) = encoded else {
                return;
            };
            if self.deliver_restamp(chat_id, seen, containers) {
                return;
            }
        }
        tracing::info!(chat_id, "chat kept changing during its re-stamp; resyncing");
        self.handle_resync(chat_id);
    }

    /// Delivers `containers` as a re-stamp to every attached connection while
    /// the chat's last revision is still `seen`. False once one has landed.
    fn deliver_restamp(
        &self,
        chat_id: &str,
        seen: Option<u64>,
        containers: Vec<Vec<mainframe_acp::EncodedItem>>,
    ) -> bool {
        let op = StreamOp::Restamp(std::sync::Arc::new(containers));
        let now = now_ms();
        for connection in self.attached_connections(chat_id) {
            let opted_in = connection.is_revision_cursors_opted_in();
            let mut sessions = connection.locked_sessions();
            if self.live_turns.last_revision(chat_id) != seen {
                return false;
            }
            deliver_op(
                &connection,
                chat_id,
                &mut sessions,
                op.clone(),
                now,
                opted_in,
            );
        }
        true
    }
}

#[cfg(test)]
#[path = "adapter_window_tests.rs"]
mod tests;
