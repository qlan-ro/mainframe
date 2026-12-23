//! Engine-internal checkpoint markers. A retry attempt or a concurrent branch
//! records its own verdict so a replay reads it back instead of re-deriving it
//! from the body: a keepGoing failure replays as settled, and a re-walk would
//! also re-run whatever the body had not reached. A marker is never a user
//! step — `project_timeline` filters every `StepKind::is_engine_marker` kind
//! before it reaches the editor, which has no verb entry for one.

use crate::error::StoreError;
use crate::store::{AutomationCheckpoint, StepKind, StepStatus, StepTransition};

use super::walk::WalkCtx;

/// Namespaces one concurrent branch's terminal marker. `@c` sits outside the
/// step-id charset (`^[a-zA-Z0-9_-]+$`), so it can never collide with a
/// user-authored step ref.
pub(crate) fn branch_marker(block_id: &str, ref_suffix: &str) -> String {
    format!("{block_id}@c{ref_suffix}")
}

/// Records one marker's terminal outcome — the shared write retry's attempts
/// and concurrent branches both use to survive a replay.
pub(crate) async fn mark_outcome(
    ctx: &WalkCtx<'_>,
    marker: &str,
    step_id: &str,
    kind: StepKind,
    status: StepStatus,
    error: Option<String>,
) -> Result<AutomationCheckpoint, StoreError> {
    let (marker, step_id) = (marker.to_string(), step_id.to_string());
    let record = ctx
        .store
        .patch_checkpoint(ctx.run_id, move |cp| {
            cp.set_step(
                &marker,
                &step_id,
                kind,
                StepTransition {
                    status,
                    outputs: None,
                    error: error.clone(),
                    wake_at: None,
                },
            );
        })
        .await?;
    Ok(record.checkpoint)
}
