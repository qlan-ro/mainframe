use super::*;
use crate::encoder;

pub(super) async fn dispatch(
    request: ReplayRequest,
    port: &dyn ResumePort,
    revision_log: Option<(&Mutex<RevisionLog>, WireRevisionCursor)>,
    options: ResumeOptions,
) -> (JsonRpcResponse, ResumeReplay) {
    let snapshot = match port.try_resume_snapshot(&request.session_id).await {
        Ok(snapshot) => snapshot,
        Err(error) => {
            return (
                rpc::error_response(request.id, error),
                ResumeReplay::default(),
            );
        }
    };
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
        &request.from,
        revision_log,
        &preview_ids,
    );
    let mut updates = resolved.updates;
    updates.push(running_state(port, &request.session_id, &snapshot.pending));
    let response = success_response(
        request.id,
        items.len(),
        resolved.full_replay,
        resolved.cursor.as_ref(),
    );
    let replay = ResumeReplay {
        updates,
        pending_gates: snapshot.pending,
        items,
        containers,
        preview_ids,
        incremental: resolved.incremental,
        item_count: ItemCount::Snapshot,
        ..ResumeReplay::default()
    };
    (response, replay)
}
