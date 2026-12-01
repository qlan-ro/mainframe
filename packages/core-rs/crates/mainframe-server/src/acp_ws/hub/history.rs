use mainframe_acp::SessionStream;
use mainframe_acp::history_page::PreparedPage;
use mainframe_acp::rpc;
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
    /// encodes the whole transcript. A caller holding the list borrowed under
    /// the cache lock should take a copy instead.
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
        tail: Option<Vec<Vec<mainframe_acp::EncodedItem>>>,
        mut page: PreparedPage,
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
        // A stream still counting the partial list of a first window moves
        // onto the whole transcript before a page counted against it lands;
        // one whose held items do not map onto it resyncs instead. The page's
        // snapshot may already hold what a revision buffered behind it
        // delivers, such as a reply's new container: the drain applies those
        // ordinals after the page, so they are not a divergence.
        let rebased = match tail {
            Some(tail) => {
                let rewritten = rewritten_ordinals(&buffered);
                stream.rebase_window(&tail, |pos| rewritten.contains(&pos), super::now_ms())
            }
            None => Ok(()),
        };
        if rebased.is_err() || stream.rebase_pending() {
            page.result = HistoryPageResult {
                stale: Some(true),
                ..HistoryPageResult::default()
            };
        } else if page.result.stale != Some(true) && !page.containers.is_empty() {
            stream.prepend_history(page.start, &page.containers, page.len, page.previews);
            if let Some(floor) = page.result.history.floor_item_id.as_deref() {
                stream.set_history_floor(floor);
            }
        }
        let mut catch_up = rebased.err().unwrap_or_default();
        catch_up.extend(drain_into(&mut stream, buffered, connection, None));
        sessions.insert(chat_id.to_string(), SessionSlot::Live(stream));
        let mut result = page.result;
        let frames = std::mem::take(&mut result.frames);
        connection.send_result(id, serde_json::json!(result), frames);
        for frame in catch_up {
            connection.send_throttled(chat_id, frame);
        }
    }

    pub(crate) fn stale_history_page(
        &self,
        connection: &FacadeConnection,
        chat_id: &str,
        id: Option<RequestId>,
    ) {
        let sessions = connection.locked_sessions();
        let floor_item_id = match sessions.get(chat_id) {
            Some(SessionSlot::Live(stream)) => stream.history_floor().map(str::to_string),
            _ => None,
        };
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
