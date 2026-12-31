//! The one scope-threading walk over a step tree, shared by validation and the
//! runtime name index so the editor and the interpreter agree on which tokens
//! and `$name`s each step can see.

use std::borrow::Cow;

use super::scope::{TokenInfo, current_item_info, step_produces};
use super::step::{ScopeRule, Step};
use super::token::{TokenSourceKind, outer_item};

/// Visits every step in authoring order with the scope it sees. `visit`
/// returns the value its bodies inherit (validation threads the enclosing
/// concurrency factor through it; callers with nothing to carry use `()`).
///
/// Each body walks a copy of the scope, so nothing produced inside a repeat,
/// loop, retry or parallel outlives it: a failed retry attempt or an earlier
/// loop pass must not hand a later step a value the run never settled on, and
/// no parallel branch sees a sibling's outputs. `repeat` bodies also see
/// `Current item`, with an enclosing Repeat's item moved one level out. Only
/// `if` re-emits both branches' outputs to later siblings, through
/// `step_produces`.
pub(crate) fn walk_scoped<C: Copy>(
    steps: &[Step],
    scope: &mut Vec<TokenInfo>,
    carry: C,
    visit: &mut impl FnMut(&Step, &[TokenInfo], C) -> C,
) {
    for step in steps {
        let inherited = visit(step, scope, carry);
        for body in step.child_bodies() {
            let mut nested = scope.clone();
            if matches!(step.scope_rule(), ScopeRule::Repeat { .. }) {
                move_items_out(&mut nested);
                nested.push(current_item_info());
            }
            walk_scoped(body, &mut nested, inherited, visit);
        }
        scope.extend(step_produces(step));
    }
}

/// What a step's own refs may read. A loop's conditions are read after a pass,
/// so they see what its body produced as well as what came before the loop.
pub(crate) fn scope_of<'a>(step: &Step, before: &'a [TokenInfo]) -> Cow<'a, [TokenInfo]> {
    let Step::Loop(block) = step else {
        return Cow::Borrowed(before);
    };
    let mut scope = before.to_vec();
    scope.extend(block.steps.iter().flat_map(step_produces));
    Cow::Owned(scope)
}

fn move_items_out(scope: &mut [TokenInfo]) {
    for info in scope {
        if info.source_kind == TokenSourceKind::Item {
            info.output = outer_item(&info.output);
            info.label = format!(
                "Outer {}",
                info.label.replace("Current ", "").to_lowercase()
            );
        }
    }
}

/// The agent steps whose outputs `step_id` can see, in authoring order.
pub(crate) fn agents_before(steps: &[Step], step_id: &str) -> Vec<String> {
    let mut agents = Vec::new();
    walk_scoped(steps, &mut Vec::new(), (), &mut |step, scope, ()| {
        if step.id() == step_id {
            agents = scope
                .iter()
                .filter(|info| {
                    info.source_kind == TokenSourceKind::Agent && info.output == "chatId"
                })
                .map(|info| info.step_id.clone())
                .collect();
        }
    });
    agents
}
