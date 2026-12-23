//! What each step kind must satisfy on its own, whatever its body holds.

use crate::domain::comparators::{comparator_wire_name, comparators_for};
use crate::domain::condition::ConditionRow;
use crate::domain::form::FormFieldType;
use crate::domain::scope::{TokenInfo, TokenType};
use crate::domain::step::{LoopBlock, MAX_REPEAT_ITEMS, RepeatBlock, RetryBlock, Step};
use crate::domain::step_verbs::{AskMeStep, SetVariableStep, WaitStep};
use crate::domain::validate_concurrency::{parallel_branch_factor, repeat_concurrency_factor};
use crate::domain::validate_variables::{set_variable_name_issue, variable_names_clashing_with};

use super::{Ctx, lookup};

/// A parked run costs nothing, so the cap is not a resource bound — it is a
/// typo guard. Anything longer than a week is a seconds/milliseconds mix-up
/// far more often than an intent; a genuinely long delay belongs on a
/// schedule trigger, not inside a run.
const MAX_WAIT_SECONDS: u32 = 7 * 24 * 60 * 60;

/// Returns the concurrency the step's nested bodies run under.
pub(super) fn check_step(
    step: &Step,
    scope: &[TokenInfo],
    ctx: &mut Ctx,
    enclosing_concurrency: u32,
) -> u32 {
    let factor = match step {
        Step::Repeat(s) => {
            check_repeat_items(s, scope, ctx);
            repeat_concurrency_factor(&s.id, s.concurrency, enclosing_concurrency, ctx)
        }
        Step::Parallel(s) => {
            let branches = s.branches.len() as u32;
            parallel_branch_factor(&s.id, branches, enclosing_concurrency, ctx)
        }
        Step::AskMe(s) => {
            check_form_fields(s, ctx);
            1
        }
        Step::RunAction(s) => {
            if s.action_id.is_empty() {
                ctx.push(&s.id, "Choose an action for this step.".to_string());
            }
            1
        }
        Step::Wait(s) => {
            check_wait(s, ctx);
            1
        }
        Step::SetVariable(s) => {
            check_variable_name(s, ctx);
            1
        }
        Step::If(s) => {
            check_condition_comparators(&s.id, &s.conditions, scope, ctx);
            1
        }
        Step::Retry(s) => {
            check_retry(s, ctx);
            1
        }
        Step::Loop(s) => {
            check_loop(s, scope, ctx);
            1
        }
        Step::AskAgent(_) | Step::Notify(_) | Step::Break(_) => 1,
    };
    enclosing_concurrency.saturating_mul(factor)
}

fn check_wait(step: &WaitStep, ctx: &mut Ctx) {
    if step.seconds == 0 {
        ctx.push(&step.id, "Set how long this step should wait.".to_string());
    } else if step.seconds > MAX_WAIT_SECONDS {
        ctx.push(
            &step.id,
            "A wait can be at most 7 days — check the unit.".to_string(),
        );
    }
}

fn check_variable_name(step: &SetVariableStep, ctx: &mut Ctx) {
    let claimed = variable_names_clashing_with(ctx.definition, &step.id);
    if let Some(message) = set_variable_name_issue(&step.name, &claimed) {
        ctx.push(&step.id, message);
    }
}

fn check_repeat_items(block: &RepeatBlock, scope: &[TokenInfo], ctx: &mut Ctx) {
    if let Some(found) = lookup(scope, &block.items)
        && found.token_type != TokenType::List
    {
        ctx.push(
            &block.id,
            format!(
                "\"{}\" isn't a list — pick a value that produces a list to repeat over.",
                found.label
            ),
        );
    }
}

fn check_retry(block: &RetryBlock, ctx: &mut Ctx) {
    if block.max_attempts == 0 {
        ctx.push(
            &block.id,
            "Set how many times this should be tried.".to_string(),
        );
    } else if block.max_attempts as usize > MAX_REPEAT_ITEMS {
        ctx.push(
            &block.id,
            format!("A retry can run at most {MAX_REPEAT_ITEMS} attempts."),
        );
    }
}

fn check_loop(block: &LoopBlock, scope: &[TokenInfo], ctx: &mut Ctx) {
    if block.conditions.is_empty() {
        ctx.push(
            &block.id,
            "Add a condition — a loop with none would never stop.".to_string(),
        );
    }
    if block.max_iterations == 0 {
        ctx.push(
            &block.id,
            "Set how many passes this loop may run.".to_string(),
        );
    } else if block.max_iterations as usize > MAX_REPEAT_ITEMS {
        ctx.push(
            &block.id,
            format!("A loop can run at most {MAX_REPEAT_ITEMS} passes."),
        );
    }
    check_condition_comparators(&block.id, &block.conditions, scope, ctx);
}

/// `If` and `Loop` share one condition shape (`ConditionRow`) and therefore
/// one comparator-compatibility check — a value's type decides which
/// comparators make sense on it regardless of which block is asking.
fn check_condition_comparators(
    step_id: &str,
    conditions: &[ConditionRow],
    scope: &[TokenInfo],
    ctx: &mut Ctx,
) {
    for condition in conditions {
        let Some(found) = lookup(scope, &condition.token) else {
            continue; // the missing ref already got its own error
        };
        if !comparators_for(found.token_type).contains(&condition.comparator) {
            ctx.push(
                step_id,
                format!(
                    "\"{}\" doesn't work on a {} value — pick a different comparator.",
                    comparator_wire_name(condition.comparator),
                    found.token_type.describe()
                ),
            );
        }
    }
}

fn check_form_fields(step: &AskMeStep, ctx: &mut Ctx) {
    for field in &step.fields {
        let label = field.label.clone().unwrap_or_default();
        if label.is_empty() && field.key.is_empty() {
            ctx.push(&step.id, "A form field needs a label.".to_string());
        }
        let is_choice = matches!(
            field.field_type,
            FormFieldType::Choice | FormFieldType::Multi
        );
        if is_choice && field.options.as_deref().is_none_or(|o| o.is_empty()) {
            let display = if label.is_empty() {
                field.key.clone()
            } else {
                label
            };
            ctx.push(
                &step.id,
                format!("\"{display}\" is a choice with no options."),
            );
        }
    }
}
