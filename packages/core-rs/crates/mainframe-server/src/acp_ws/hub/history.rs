use mainframe_acp::history_page::PreparedPage;
use mainframe_acp::{EncodedItem, ResumePort, SessionStream, ThrottledFrame, rpc};
use mainframe_types::acp::extensions::{HistoryPageResult, HistoryState};
use mainframe_types::acp::jsonrpc::RequestId;

use std::collections::HashSet;

use super::super::facade_conn::{FacadeConnection, SessionSlot, StreamOp};
use super::FacadeHub;
use super::fanout::drain_into;

impl FacadeHub {
    pub(crate) fn begin_history_page(
        &self,
        connection: &FacadeConnection,
        chat_id: &str,
        before: &str,
    ) -> Option<SessionStream> {
        let mut sessions = connection.locked_sessions();
        let Some(SessionSlot::Live(stream)) = sessions.get(chat_id) else {
            return None;
        };
        if stream.history_floor() != Some(before) {
            return None;
        }
        let previous = sessions.insert(
            chat_id.to_string(),
            SessionSlot::AwaitingSeed {
                pending: Vec::new(),
            },
        );
        match previous {
            Some(SessionSlot::Live(stream)) => Some(stream),
            _ => None,
        }
    }

    /// Raises the connection's history floor after the client cut its window back to the newest
    /// page. None when the session is not live on this connection or the floor cannot rise.
    pub(crate) fn raise_history_floor(
        &self,
        connection: &FacadeConnection,
        chat_id: &str,
        floor_item_id: &str,
    ) -> Option<HistoryState> {
        let mut sessions = connection.locked_sessions();
        let Some(SessionSlot::Live(stream)) = sessions.get_mut(chat_id) else {
            return None;
        };
        stream
            .raise_history_floor(floor_item_id)
            .then(|| HistoryState {
                has_more: true,
                floor_item_id: Some(floor_item_id.to_string()),
                context_item_ids: None,
            })
    }

    /// Whether serving a page would first seed the chat's revision log, which
    /// encodes the whole transcript. A caller should then take a copy of the
    /// list: borrowing it holds up the chat's display updates.
    pub(crate) fn history_seed_pending(&self, chat_id: &str) -> bool {
        use mainframe_types::sync::LockExt as _;
        self.revision_log_for_resume(self.has_revision_log(chat_id), chat_id)
            .is_some_and(|log| !log.lock_recover().is_seeded())
    }

    pub(crate) fn finish_history_page(
        &self,
        connection: &FacadeConnection,
        chat_id: &str,
        id: Option<RequestId>,
        mut stream: SessionStream,
        rebase: Option<PageRebase>,
        page: PreparedPage,
    ) {
        let mut sessions = connection.locked_sessions();
        let Some(buffered) = sessions.remove(chat_id) else {
            connection.send_json(&rpc::success_response(
                id,
                serde_json::json!(HistoryPageResult {
                    stale: Some(true),
                    ..HistoryPageResult::default()
                }),
            ));
            return;
        };
        let (mut result, mut catch_up) = land_page(&mut stream, &buffered, rebase, page);
        catch_up.extend(drain_into(&mut stream, buffered, connection, &[]));
        sessions.insert(chat_id.to_string(), SessionSlot::Live(stream));
        let frames = std::mem::take(&mut result.frames);
        connection.send_result(id, serde_json::json!(result), frames);
        for frame in catch_up {
            connection.send_throttled(chat_id, frame);
        }
    }

    /// The oldest item the connection has loaded of a session with earlier
    /// ones, when it is live there.
    pub(crate) fn history_floor(
        &self,
        connection: &FacadeConnection,
        chat_id: &str,
    ) -> Option<String> {
        floor_of(connection.locked_sessions().get(chat_id))
    }

    pub(crate) fn stale_history_page(
        &self,
        connection: &FacadeConnection,
        chat_id: &str,
        id: Option<RequestId>,
    ) {
        let sessions = connection.locked_sessions();
        let floor_item_id = floor_of(sessions.get(chat_id));
        connection.send_json(&rpc::success_response(
            id,
            serde_json::json!(HistoryPageResult {
                history: HistoryState {
                    has_more: floor_item_id.is_some(),
                    floor_item_id,
                    context_item_ids: None,
                },
                stale: Some(true),
                ..HistoryPageResult::default()
            }),
        ));
    }
}

fn floor_of(slot: Option<&SessionSlot>) -> Option<String> {
    match slot {
        Some(SessionSlot::Live(stream)) => stream.history_floor().map(str::to_string),
        _ => None,
    }
}

/// What a stream still counting the partial list of a first window is rebased
/// onto before a page counted against the whole transcript lands.
pub(crate) struct PageRebase {
    /// The transcript's tail from the page's floor, read with the page.
    pub(crate) tail: Vec<Vec<EncodedItem>>,
    /// Ordinals that read projected ahead of the revisions the hub has handled.
    pub(crate) unemitted: HashSet<usize>,
}

impl PageRebase {
    /// Asked after the page's read and before it lands: a revision the read
    /// ran ahead of either buffers behind the page or arrives after it, with
    /// the emission that carries these ordinals.
    pub(crate) fn read(tail: Vec<Vec<EncodedItem>>, port: &dyn ResumePort, chat_id: &str) -> Self {
        let unemitted = port
            .unemitted_display_ordinals(chat_id)
            .into_iter()
            .collect();
        Self { tail, unemitted }
    }
}

/// Rebases a stream still counting a partial list onto the whole transcript,
/// then prepends the page; one whose held items do not map resyncs, and the
/// page goes stale. The page's snapshot may already hold what a revision still
/// to reach the stream delivers, such as a reply's new container: one buffered
/// behind the page, which the drain applies after it, or one the read
/// projected before its emission. Those ordinals are not a divergence.
/// Returns the page's result and the frames due before the drain's.
fn land_page(
    stream: &mut SessionStream,
    buffered: &SessionSlot,
    rebase: Option<PageRebase>,
    mut page: PreparedPage,
) -> (HistoryPageResult, Vec<ThrottledFrame>) {
    let rebased = match rebase {
        Some(PageRebase {
            tail,
            mut unemitted,
        }) => {
            unemitted.extend(rewritten_ordinals(buffered));
            stream.rebase_window(&tail, |pos| unemitted.contains(&pos), super::now_ms())
        }
        None => Ok(()),
    };
    if rebased.is_err() || stream.rebase_pending() {
        page.result = HistoryPageResult {
            stale: Some(true),
            ..HistoryPageResult::default()
        };
    } else if page.result.stale != Some(true) && !page.containers.is_empty() {
        stream.prepend_history(page.start, &page.containers, page.previews);
        if let Some(floor) = page.result.history.floor_item_id.as_deref() {
            stream.set_history_floor(floor);
        }
    }
    (page.result, rebased.err().unwrap_or_default())
}

/// The ordinals the revisions buffered while a page was in flight rewrite.
fn rewritten_ordinals(buffered: &SessionSlot) -> HashSet<usize> {
    let SessionSlot::AwaitingSeed { pending } = buffered else {
        return HashSet::new();
    };
    pending
        .iter()
        .filter_map(|op| match op {
            StreamOp::Revision { delta, .. } => Some(delta),
            _ => None,
        })
        .flat_map(|delta| delta.changes.iter().map(|(pos, _)| *pos))
        .collect()
}

pub(super) fn resume_floor(reply: &mainframe_types::acp::jsonrpc::JsonRpcResponse) -> Option<&str> {
    let mainframe_types::acp::jsonrpc::JsonRpcOutcome::Result { result } = &reply.outcome else {
        return None;
    };
    result
        .get("_meta")?
        .get(mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE)?
        .get("history")?
        .get("floorItemId")?
        .as_str()
}

#[cfg(test)]
impl FacadeHub {
    /// Give `chat_id` an unseeded revision log, as a resume would.
    pub(crate) fn open_revision_log_for_test(&self, chat_id: &str) {
        self.revision_log_for_resume(true, chat_id);
    }

    pub(crate) fn reset_revision_epoch_for_test(&self, chat_id: &str) {
        self.reset_revision_epoch(chat_id);
    }
}
