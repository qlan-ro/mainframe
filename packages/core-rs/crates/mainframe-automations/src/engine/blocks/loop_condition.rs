use super::*;
use crate::domain::{ConditionMatch, ConditionRow, find_step_by_id};
use crate::tokens::Scope;

pub(super) async fn loop_continues(
    block: &LoopBlock,
    current: AutomationCheckpoint,
    ctx: &WalkCtx<'_>,
    frame: &WalkFrame,
    index: u32,
) -> Result<(bool, AutomationCheckpoint), StoreError> {
    let pass_frame = frame.pass(index as usize);
    if pass_frame.has_started(&block.steps, &current) {
        return Ok((true, current));
    }
    let keep_going = match index.checked_sub(1) {
        None => {
            let scope = build_scope(&current, frame, ctx.clock.clone());
            wants_first_pass(block, &scope)
        }
        // The test reads the PREVIOUS pass's outputs, so it must be built in
        // that pass's frame — a body step writes `probe#0`, which is invisible
        // from the block's own frame.
        Some(previous) => {
            let test_frame = frame.pass(previous as usize);
            let scope = build_scope(&current, &test_frame, ctx.clock.clone());
            wants_another_pass(block, &scope)
        }
    };
    settle_condition(
        ctx,
        &block.id,
        &block.conditions,
        &pass_frame,
        current,
        keep_going,
    )
    .await
}

/// Nothing in the body has run yet, so a `while` takes what it asks about the
/// body as true and lets the other rows decide.
fn wants_first_pass(block: &LoopBlock, scope: &Scope<'_>) -> bool {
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

fn wants_another_pass(block: &LoopBlock, scope: &Scope<'_>) -> bool {
    let matched = evaluate(&block.conditions, block.match_mode, scope);
    match block.mode {
        LoopMode::While => matched,
        LoopMode::Until => !matched,
    }
}
