//! If/Repeat block execution. Blocks never write a checkpoint entry under their
//! own id — only leaf verbs do — so re-entering one on resume is always safe:
//! the nested walk short-circuits on already-terminal steps.

use crate::domain::{
    ConditionMatch, ConditionRow, IfBlock, LoopBlock, LoopMode, MAX_REPEAT_ITEMS, RepeatBlock,
    RetryBlock, Step, find_step_by_id,
};
use crate::error::StoreError;
use crate::store::{AutomationCheckpoint, StepKind, StepStatus};
use crate::tokens::{Scope, TokenValue, evaluate};

use super::WalkResult;
use super::blocks_concurrent_repeat;
use super::checkpoint::{WalkFrame, build_scope, has_begun, last_begun_pass};
use super::markers::mark_outcome;
use super::walk::{StepsResult, WalkCtx, walk_frame};

pub(crate) async fn run_if(
    block: &IfBlock,
    checkpoint: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
) -> Result<StepsResult, StoreError> {
    // An arm that has begun is finished: `now` moves on, so asking again after a
    // park could run the other one as well.
    let begun = |arm: &[Step]| has_begun(&checkpoint, arm, &frame.ref_suffix);
    let matched = begun(&block.then)
        || !begun(&block.otherwise) && {
            let scope = build_scope(&checkpoint, frame, ctx.clock.clone());
            evaluate(&block.conditions, block.match_mode, &scope)
        };
    let branch = if matched {
        &block.then
    } else {
        &block.otherwise
    };
    walk_frame(branch, checkpoint, ctx, frame.clone()).await
}

pub(crate) async fn run_repeat(
    block: &RepeatBlock,
    checkpoint: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
) -> Result<StepsResult, StoreError> {
    let resolved = {
        let scope = build_scope(&checkpoint, frame, ctx.clock.clone());
        scope.resolve(&block.items)
    };
    let Some(TokenValue::List(items)) = resolved else {
        let error = format!(
            "repeat '{}' items token did not resolve to a list",
            block.id
        );
        return Ok(StepsResult::failed(error, checkpoint));
    };
    if items.len() > MAX_REPEAT_ITEMS {
        let error = format!(
            "list has {} items, exceeds the {MAX_REPEAT_ITEMS}-item limit",
            items.len()
        );
        return Ok(StepsResult::failed(error, checkpoint));
    }

    // Absent or 1 keeps this exact sequential loop; concurrency > 1 hands
    // scheduling to the branch driver instead.
    if let Some(concurrency) = block.concurrency.filter(|&n| n > 1) {
        return blocks_concurrent_repeat::run_repeat_concurrent(
            block,
            &items,
            concurrency,
            checkpoint,
            ctx,
            frame,
        )
        .await;
    }

    repeat_sequential(block, items, checkpoint, ctx, frame).await
}

/// Retry: re-walk the body from the top until it succeeds or the attempts run
/// out.
///
/// Each attempt gets its own frame AND a marker entry recording its outcome.
/// A failed body does not always leave a failed leaf behind (a loop that ran
/// out of passes fails on its own, and a keepGoing failure replays as
/// settled), so the marker, not a replay of the body, is the attempt's
/// verdict. It is also what lets a restart mid-retry resume on the right
/// attempt instead of starting over.
pub(crate) async fn run_retry(
    block: &RetryBlock,
    checkpoint: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
) -> Result<StepsResult, StoreError> {
    let mut current = checkpoint;
    let mut last_error: Option<String> = None;

    for attempt in 0..block.max_attempts {
        let marker = format!("{}@a{}{}", block.id, attempt, frame.ref_suffix);
        match current.steps.get(&marker) {
            Some(entry) if entry.status == StepStatus::Succeeded => {
                return Ok(StepsResult::new(WalkResult::Done, current));
            }
            Some(entry) if entry.status == StepStatus::Failed => {
                last_error = entry.error.clone();
                continue;
            }
            _ => {}
        }

        let StepsResult { result, checkpoint } =
            walk_frame(&block.steps, current, ctx, frame.pass(attempt as usize)).await?;
        current = checkpoint;

        match result {
            WalkResult::Done => {
                current = mark_attempt(ctx, &marker, block, StepStatus::Succeeded, None).await?;
                return Ok(StepsResult::new(WalkResult::Done, current));
            }
            WalkResult::Failed { error } => {
                current =
                    mark_attempt(ctx, &marker, block, StepStatus::Failed, Some(error.clone()))
                        .await?;
                last_error = Some(error);
            }
            // Parked mid-attempt, or a break unwinding to an outer loop: the
            // attempt is unfinished, so it gets no marker and the resume
            // re-enters the same frame.
            other => {
                return Ok(StepsResult::new(other, current));
            }
        }
    }

    let error = last_error
        .unwrap_or_else(|| format!("retry '{}' ran no attempts — maxAttempts is 0", block.id));
    Ok(StepsResult::failed(error, current))
}

async fn mark_attempt(
    ctx: &WalkCtx<'_>,
    marker: &str,
    block: &RetryBlock,
    status: StepStatus,
    error: Option<String>,
) -> Result<AutomationCheckpoint, StoreError> {
    mark_outcome(
        ctx,
        marker,
        &block.id,
        StepKind::RetryAttempt,
        status,
        error,
    )
    .await
}

/// Condition loop. Unlike `run_repeat`, the continue test is re-evaluated
/// against a freshly built scope every pass, so the body's own outputs decide
/// whether there is another one.
pub(crate) async fn run_loop(
    block: &LoopBlock,
    checkpoint: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
) -> Result<StepsResult, StoreError> {
    let begun = last_begun_pass(&checkpoint, &block.steps, &frame.ref_suffix);
    let begun = begun.and_then(|pass| u32::try_from(pass).ok());
    let mut current = checkpoint;
    for index in begun.unwrap_or(0)..block.max_iterations {
        if begun != Some(index) && !loop_continues(block, &current, ctx, frame, index) {
            return Ok(StepsResult::new(WalkResult::Done, current));
        }

        let pass_frame = frame.pass(index as usize);
        let StepsResult { result, checkpoint } =
            walk_frame(&block.steps, current, ctx, pass_frame).await?;
        current = checkpoint;
        if matches!(result, WalkResult::Broke) {
            return Ok(StepsResult::new(WalkResult::Done, current));
        }
        if !matches!(result, WalkResult::Done) {
            return Ok(StepsResult::new(result, current));
        }
    }

    if !loop_continues(block, &current, ctx, frame, block.max_iterations) {
        return Ok(StepsResult::new(WalkResult::Done, current));
    }
    // Bound exhausted with the condition still unmet. Failing is the honest
    // report — a poll that never went green must not read as one that did.
    let error = format!(
        "loop '{}' stopped after {} passes without its condition being met",
        block.id, block.max_iterations
    );
    Ok(StepsResult::failed(error, current))
}

fn loop_continues(
    block: &LoopBlock,
    checkpoint: &AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
    index: u32,
) -> bool {
    // The test reads the previous pass's outputs, so it is built in that pass's
    // frame: a body step writes `probe#0`, which the block's own frame cannot see.
    let Some(previous) = index.checked_sub(1) else {
        let scope = build_scope(checkpoint, frame, ctx.clock.clone());
        return wants_first_pass(block, &scope);
    };
    let test_frame = frame.pass(previous as usize);
    let scope = build_scope(checkpoint, &test_frame, ctx.clock.clone());
    wants_another_pass(block, &scope)
}

/// Nothing in the body has run yet, so a `while` takes what it asks about the
/// body as true and lets the other rows decide.
fn wants_first_pass(block: &LoopBlock, scope: &Scope) -> bool {
    if block.mode == LoopMode::Until {
        return wants_another_pass(block, scope);
    }
    let (open, known): (Vec<ConditionRow>, Vec<ConditionRow>) =
        block.conditions.iter().cloned().partition(|row| {
            scope.resolve(&row.token).is_none()
                && find_step_by_id(&block.steps, &row.token.step_id).is_some()
        });
    let assumed = block.match_mode == ConditionMatch::Any && !open.is_empty();
    assumed || evaluate(&known, block.match_mode, scope)
}

fn wants_another_pass(block: &LoopBlock, scope: &Scope) -> bool {
    let matched = evaluate(&block.conditions, block.match_mode, scope);
    match block.mode {
        LoopMode::While => matched,
        LoopMode::Until => !matched,
    }
}

async fn repeat_sequential(
    block: &RepeatBlock,
    items: Vec<TokenValue>,
    checkpoint: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
) -> Result<StepsResult, StoreError> {
    let begun = last_begun_pass(&checkpoint, &block.steps, &frame.ref_suffix).unwrap_or(0);
    let mut current = checkpoint;
    for (index, item) in items.into_iter().enumerate().skip(begun) {
        let iter_frame = frame.iteration(index, item);
        let StepsResult { result, checkpoint } =
            walk_frame(&block.steps, current, ctx, iter_frame).await?;
        current = checkpoint;
        // A break leaves the loop, and the loop itself completes normally.
        if matches!(result, WalkResult::Broke) {
            break;
        }
        if !matches!(result, WalkResult::Done) {
            return Ok(StepsResult::new(result, current));
        }
    }
    Ok(StepsResult::new(WalkResult::Done, current))
}
