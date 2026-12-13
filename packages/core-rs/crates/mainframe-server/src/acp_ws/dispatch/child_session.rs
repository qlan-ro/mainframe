//! A client observes a child session and answers the requests the agent sends
//! for it, nothing more. No child advertises `cancel`, so `session/cancel` for
//! one is ignored, and every request that names one is refused with `-32602`.
//! Answers to the agent's requests are responses and never reach this check.

use mainframe_acp::children::is_child_session;
use mainframe_acp::rpc::{self, InboundFrame};

/// `Some` when `frame` names a child session: the reply to write, if any.
pub(super) fn refuse(frame: &InboundFrame) -> Option<Option<String>> {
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
