//! Linear step walker: skip committed steps, park on `waiting`, execute the
//! first live leaf, commit, continue. If/Repeat never write an entry under
//! their own id — only leaf verbs do — so re-entering a block on resume is
//! always safe.

use std::slice::from_ref;
use std::sync::Arc;

use serde_json::{Map, Value};

use crate::domain::Step;
use crate::error::StoreError;
use crate::ports::{AutomationEvent, Clock, EventSink, to_run_summary};
use crate::store::{
    AutomationCheckpoint, RunRecord, RunStore, StepKind, StepStatus, StepTransition, epoch_ms_now,
};
use crate::tokens::{NameIndex, NameMap, render};

use super::checkpoint::{WalkFrame, build_scope, has_begun};
use super::{BoxFuture, StepOutcome, VerbContext, VerbPorts, WalkResult, blocks, blocks_parallel};

pub(crate) struct WalkCtx<'a> {
    pub run_id: &'a str,
    pub store: &'a RunStore,
    pub ports: &'a dyn VerbPorts,
    pub clock: Arc<dyn Clock>,
    pub events: &'a dyn EventSink,
    pub names: &'a NameIndex,
}

pub(crate) struct StepsResult {
    pub result: WalkResult,
    pub checkpoint: AutomationCheckpoint,
}

impl StepsResult {
    pub(crate) fn new(result: WalkResult, checkpoint: AutomationCheckpoint) -> Self {
        Self { result, checkpoint }
    }

    pub(crate) fn failed(error: String, checkpoint: AutomationCheckpoint) -> Self {
        Self::new(WalkResult::Failed { error }, checkpoint)
    }
}

pub(crate) async fn walk_steps(
    steps: &[Step],
    checkpoint: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
) -> Result<WalkResult, StoreError> {
    let outcome = walk_frame(steps, checkpoint, ctx, WalkFrame::default()).await?;
    Ok(outcome.result)
}

/// Boxed for async recursion (blocks re-enter `walk_frame` for their bodies).
pub(crate) fn walk_frame<'a>(
    steps: &'a [Step],
    checkpoint: AutomationCheckpoint,
    ctx: &'a WalkCtx<'a>,
    frame: WalkFrame,
) -> BoxFuture<'a, Result<StepsResult, StoreError>> {
    Box::pin(async move {
        let mut current = checkpoint;
        // Steps run in order, so the ones before the last that began are finished.
        // A block may have left no entry, and asking it again could change its mind.
        let begun = |step: &Step| has_begun(&current, from_ref(step), &frame.ref_suffix);
        let resume_at = steps.iter().rposition(begun).unwrap_or(0);
        for step in &steps[resume_at..] {
            let step_ref = format!("{}{}", step.id(), frame.ref_suffix);
            let entry = current.steps.get(&step_ref);
            match entry.map(|e| e.status) {
                // A failure replays as a failure unless the step keeps going,
                // so whichever block encloses it (retry, concurrent branch,
                // a keepGoing repeat) reaches the same verdict as on the pass
                // that wrote it — including a failure settled out of band.
                Some(StepStatus::Failed) if !step.keep_going() => {
                    let error = entry.and_then(|e| e.error.clone()).unwrap_or_default();
                    return Ok(StepsResult::failed(error, current));
                }
                Some(StepStatus::Succeeded | StepStatus::Skipped | StepStatus::Failed) => continue,
                Some(StepStatus::Waiting) => {
                    return Ok(StepsResult::new(WalkResult::Parked, current));
                }
                Some(StepStatus::Running) | None => {}
            }
            let StepsResult { result, checkpoint } =
                run_step(step, &step_ref, current, ctx, &frame).await?;
            current = checkpoint;
            let fatal = matches!(result, WalkResult::Failed { .. }) && !step.keep_going();
            // `Broke` unwinds to the nearest enclosing loop, so it stops this
            // frame the same way a park does.
            if matches!(result, WalkResult::Parked | WalkResult::Broke) || fatal {
                return Ok(StepsResult::new(result, current));
            }
        }
        Ok(StepsResult::new(WalkResult::Done, current))
    })
}

async fn run_step(
    step: &Step,
    step_ref: &str,
    checkpoint: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
) -> Result<StepsResult, StoreError> {
    match step {
        Step::If(block) => blocks::run_if(block, checkpoint, ctx, frame).await,
        Step::Repeat(block) => blocks::run_repeat(block, checkpoint, ctx, frame).await,
        Step::Loop(block) => blocks::run_loop(block, checkpoint, ctx, frame).await,
        Step::Retry(block) => blocks::run_retry(block, checkpoint, ctx, frame).await,
        Step::Parallel(block) => blocks_parallel::run_parallel(block, checkpoint, ctx, frame).await,
        // Not a leaf: it writes no checkpoint entry and produces no outputs,
        // it only redirects the walk.
        Step::Break(_) => Ok(StepsResult::new(WalkResult::Broke, checkpoint)),
        _ => run_leaf(step, step_ref, checkpoint, ctx, frame).await,
    }
}

async fn run_leaf(
    step: &Step,
    step_ref: &str,
    checkpoint: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
) -> Result<StepsResult, StoreError> {
    // Restart-mid-action policy: commit a pre-effect `running` marker for verbs
    // whose side effects cannot be blindly re-run after a crash.
    let non_idempotent = matches!(step, Step::RunAction(_) | Step::AskAgent(_));
    let current = if non_idempotent {
        commit(ctx, step, step_ref, StepStatus::Running, None, None)
            .await?
            .checkpoint
    } else {
        checkpoint
    };

    let scope = build_scope(&current, frame, ctx.clock.clone());
    let no_names = NameMap::new();
    let names = ctx.names.get(step.id()).unwrap_or_else(|| {
        tracing::warn!(
            run_id = ctx.run_id,
            step_id = step.id(),
            "step missing from the name index; rendering with no bound names"
        );
        &no_names
    });
    let verb_ctx = VerbContext {
        run_id: ctx.run_id,
        step_ref,
        scope: &scope,
        names,
    };
    let outcome = dispatch(step, ctx.ports, verb_ctx).await;

    settle_leaf(outcome, ctx, step, step_ref).await
}

/// Every leaf-step terminal transition streams to the run view.
fn emit_settled(ctx: &WalkCtx<'_>, record: &RunRecord) {
    ctx.events.emit(AutomationEvent::RunUpdated {
        run: to_run_summary(record),
    });
}

fn commit_keys(step: &Step, step_ref: &str) -> (String, String, StepKind) {
    (step_ref.to_string(), step.id().to_string(), step.kind())
}

async fn commit(
    ctx: &WalkCtx<'_>,
    step: &Step,
    step_ref: &str,
    status: StepStatus,
    outputs: Option<Map<String, Value>>,
    error: Option<String>,
) -> Result<RunRecord, StoreError> {
    let (step_ref, step_id, kind) = commit_keys(step, step_ref);
    ctx.store
        .patch_checkpoint(ctx.run_id, move |cp| {
            cp.set_step(
                &step_ref,
                &step_id,
                kind,
                StepTransition {
                    status,
                    outputs,
                    error,
                    wake_at: None,
                },
            );
        })
        .await
}

async fn dispatch(step: &Step, ports: &dyn VerbPorts, ctx: VerbContext<'_>) -> StepOutcome {
    match step {
        Step::AskAgent(s) => ports.ask_agent(s, ctx).await,
        Step::AskMe(s) => ports.ask_me(s, ctx).await,
        Step::RunAction(s) => ports.run_action(s, ctx).await,
        Step::Notify(s) => ports.notify(s, ctx).await,
        // Pure and engine-internal: no port, and nothing to make idempotent.
        Step::SetVariable(s) => StepOutcome::Completed {
            outputs: Map::from_iter([(
                "value".to_string(),
                Value::String(render(&s.value, ctx.scope, ctx.names)),
            )]),
        },
        // Parks on a wake_at the due-sweep resumes; no port, no side effect.
        Step::Wait(s) => StepOutcome::Wait {
            wake_at: Some(epoch_ms_now() + i64::from(s.seconds) * 1_000),
        },
        // Unreachable by construction (run_step routes blocks and break
        // first); a graceful error beats a forbidden panic in library code.
        Step::If(_)
        | Step::Repeat(_)
        | Step::Loop(_)
        | Step::Retry(_)
        | Step::Parallel(_)
        | Step::Break(_) => StepOutcome::Failed {
            error: "internal: block dispatched as a leaf verb".to_string(),
        },
    }
}

async fn settle_leaf(
    outcome: StepOutcome,
    ctx: &WalkCtx<'_>,
    step: &Step,
    step_ref: &str,
) -> Result<StepsResult, StoreError> {
    match outcome {
        StepOutcome::Completed { outputs } => {
            let record = commit(
                ctx,
                step,
                step_ref,
                StepStatus::Succeeded,
                Some(outputs),
                None,
            )
            .await?;
            emit_settled(ctx, &record);
            Ok(StepsResult::new(WalkResult::Done, record.checkpoint))
        }
        StepOutcome::Wait { wake_at } => {
            let (step_ref_owned, step_id, kind) = commit_keys(step, step_ref);
            let record = ctx
                .store
                .patch_checkpoint(ctx.run_id, move |cp| {
                    cp.park_step(&step_ref_owned, &step_id, kind, wake_at);
                })
                .await?;
            Ok(StepsResult::new(WalkResult::Parked, record.checkpoint))
        }
        StepOutcome::Failed { error } => {
            let record = commit(
                ctx,
                step,
                step_ref,
                StepStatus::Failed,
                None,
                Some(error.clone()),
            )
            .await?;
            emit_settled(ctx, &record);
            Ok(StepsResult::failed(error, record.checkpoint))
        }
    }
}
