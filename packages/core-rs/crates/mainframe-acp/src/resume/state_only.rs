//! A `session/resume` without `replayFrom`: ACP sends no history, only the
//! current state. The caller still seeds its live diff state with every item,
//! so later frames carry only what changes from here on.

use super::*;
use crate::encoder;
use mainframe_types::acp::jsonrpc::RequestId;
use mainframe_types::sync::LockExt as _;

pub(super) async fn dispatch(
    id: Option<RequestId>,
    resume: ResumeSessionRequest,
    port: &dyn ResumePort,
    revision_log: Option<(&Mutex<RevisionLog>, WireRevisionCursor)>,
) -> (JsonRpcResponse, ResumeReplay) {
    let snapshot = match port.try_resume_snapshot(&resume.session_id).await {
        Ok(snapshot) => snapshot,
        Err(error) => return (rpc::error_response(id, error), ResumeReplay::empty()),
    };
    let containers = encoder::encode_containers(&snapshot.messages, snapshot.streaming);
    if let Some((log, _)) = revision_log {
        log.lock_recover().seed_containers(&containers);
    }
    let items: Vec<EncodedItem> = containers.iter().flatten().cloned().collect();
    let pending_permission_request = snapshot
        .pending
        .as_ref()
        .map(|request| build_pending_permission_request(&resume.session_id, request));
    let response = success_response(id, 0, false, None);
    let replay = ResumeReplay {
        updates: vec![running_state(port, &resume.session_id)],
        pending_permission_request,
        pending_gate: snapshot.pending,
        items,
        containers,
        ..ResumeReplay::empty()
    };
    (response, replay)
}
