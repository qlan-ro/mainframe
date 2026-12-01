use super::*;
use crate::encoder;
use mainframe_types::acp::jsonrpc::RequestId;

pub(super) async fn dispatch(
    id: Option<RequestId>,
    resume: ResumeSessionRequest,
    port: &dyn ResumePort,
    revision_log: Option<(&Mutex<RevisionLog>, WireRevisionCursor)>,
    options: ResumeOptions,
) -> (JsonRpcResponse, ResumeReplay) {
    let snapshot = match port.try_resume_snapshot(&resume.session_id).await {
        Ok(snapshot) => snapshot,
        Err(error) => return (rpc::error_response(id, error), ResumeReplay::empty()),
    };
    prepare_replay(id, &resume, port, revision_log, options, snapshot)
}

fn prepare_replay(
    id: Option<RequestId>,
    resume: &ResumeSessionRequest,
    port: &dyn ResumePort,
    revision_log: Option<(&Mutex<RevisionLog>, WireRevisionCursor)>,
    options: ResumeOptions,
    snapshot: ResumeSnapshot,
) -> (JsonRpcResponse, ResumeReplay) {
    let containers = encoder::encode_containers(&snapshot.messages, snapshot.streaming);
    let items: Vec<EncodedItem> = containers.iter().flatten().cloned().collect();
    // Only an opted-in connection previews old results, and the set is fixed
    // here so the replay frames and the caller's seeded diff state trim exactly
    // the same ids.
    let preview_ids = if options.result_previews {
        replay_previews::preview_ids(&containers)
    } else {
        HashSet::new()
    };
    let resolved = revision::resolve(
        &items,
        &containers,
        resume.replay_from.as_ref(),
        revision_log,
        &preview_ids,
    );
    let mut updates = resolved.updates;
    updates.push(running_state(port, &resume.session_id));

    let pending_permission_request = snapshot
        .pending
        .as_ref()
        .map(|request| build_pending_permission_request(&resume.session_id, request));
    let response = success_response(
        id,
        items.len(),
        resolved.full_replay,
        resolved.cursor.as_ref(),
    );
    (
        response,
        ResumeReplay {
            updates,
            pending_permission_request,
            pending_gate: snapshot.pending,
            items,
            containers,
            preview_ids,
            seed_copy: None,
            incremental: resolved.incremental,
            oldest_cut: Default::default(),
            item_count: super::replay_types::ItemCount::Snapshot,
            partial_list: false,
        },
    )
}
