//! Engine-internal checkpoint markers. A retry attempt or a concurrent branch
//! records its own verdict so a replay reads it back instead of re-deriving it
//! from the body: a keepGoing failure replays as settled, and a re-walk would
//! also re-run whatever the body had not reached. A condition that reads the
//! clock records its answer, which a later replay could not repeat. A marker is
//! never a user step — `project_timeline` filters every
//! `StepKind::is_engine_marker` kind before it reaches the editor, which has no
//! verb entry for one.

use crate::domain::{ConditionRow, TOKEN_STEP_BUILTIN};
use crate::error::StoreError;
use crate::store::{AutomationCheckpoint, StepKind, StepStatus};

use super::checkpoint::WalkFrame;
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
                crate::store::StepTransition {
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

/// Holds a block to the first answer its conditions gave in this frame.
/// `today` and `now` move while a run is parked, so a test that reads them is
/// recorded; every other token replays to the same value.
pub(crate) async fn settle_condition(
    ctx: &WalkCtx<'_>,
    block_id: &str,
    conditions: &[ConditionRow],
    frame: &WalkFrame,
    checkpoint: AutomationCheckpoint,
    answer: bool,
) -> Result<(bool, AutomationCheckpoint), StoreError> {
    let reads_clock = conditions
        .iter()
        .any(|row| row.token.step_id == TOKEN_STEP_BUILTIN);
    if !reads_clock {
        return Ok((answer, checkpoint));
    }
    let marker = format!("{block_id}@i{}", frame.ref_suffix);
    let recorded = checkpoint.steps.get(&marker).map(|entry| entry.status);
    if let Some(status) = recorded {
        return Ok((status == StepStatus::Succeeded, checkpoint));
    }
    let status = if answer {
        StepStatus::Succeeded
    } else {
        StepStatus::Skipped
    };
    let kind = StepKind::ConditionOutcome;
    let checkpoint = mark_outcome(ctx, &marker, block_id, kind, status, None).await?;
    Ok((answer, checkpoint))
}
