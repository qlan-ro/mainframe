//! A client observes a child session and answers the requests the agent sends
//! for it. Stopping a child or one of its items goes through the item's own
//! `cancel` (`work_cancel.rs`); every other request that names a child is
//! refused with `-32602`, and any other notification is ignored. Answers to
//! the agent's requests are responses and never reach this check.

use std::sync::Arc;

use mainframe_acp::children::is_child_session;
use mainframe_acp::rpc::{self, InboundFrame};

use crate::ctx::AppCtx;

use super::super::facade_conn::FacadeConnection;
use super::work_cancel;

/// Start a stop of one item, refuse any other frame that names a child, and
/// pass the rest on. `Err` holds the reply to write, if any.
pub(super) fn screen(
    frame: InboundFrame,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) -> Result<InboundFrame, Option<String>> {
    if work_cancel::is_work_cancel(&frame) {
        work_cancel::start(frame, ctx, connection);
        return Err(None);
    }
    match refuse(&frame) {
        Some(reply) => Err(reply),
        None => Ok(frame),
    }
}

/// `Some` when `frame` names a child session: the reply to write, if any.
fn refuse(frame: &InboundFrame) -> Option<Option<String>> {
    let (id, method, params) = match frame {
        InboundFrame::Request(request) => {
            (Some(request.id.clone()), &request.method, &request.params)
        }
        InboundFrame::Notification(note) => (None, &note.method, &note.params),
        InboundFrame::Response(_) => return None,
    };
    let session = params.as_ref()?.get("sessionId")?.as_str()?;
    if !is_child_session(session) {
        return None;
    }
    let error = rpc::invalid_params(&format!(
        "{method} is not permitted for child session {session}"
    ));
    Some(id.map(|id| super::wire(&rpc::error_response(id, error))))
}
