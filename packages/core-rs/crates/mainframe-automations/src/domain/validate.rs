//! Plain-language, scope-aware validation. Every issue is pinned to
//! the offending stepId (`None` only for automation-level issues) with a
//! message a non-programmer can act on.

use std::collections::HashMap;

use serde::Serialize;

use crate::tokens::variables::build_variable_namespace;

use super::automation::AutomationDefinition;
use super::scope::{TokenInfo, builtin_tokens, step_produces, trigger_tokens};
use super::scoped_walk::walk_scoped;
use super::step::Step;
use super::step_reads::{scope_of, step_refs};
use super::token::{TOKEN_STEP_BUILTIN, TOKEN_STEP_CURRENT, TokenRef};
use super::validate_variables::unresolved_variable_names;

mod ids;
mod steps;

use ids::validate_step_ids;
use steps::check_step;

/// How much an issue costs the user. Only `Error` blocks a save; a `Warning` is
/// reported and saved anyway.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ValidationLevel {
    Error,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationError {
    /// `None` for automation-level issues (serialized as `null`).
    pub step_id: Option<String>,
    pub level: ValidationLevel,
    pub message: String,
}

impl ValidationError {
    fn on_step(step_id: &str, message: String) -> Self {
        Self {
            step_id: Some(step_id.to_string()),
            level: ValidationLevel::Error,
            message,
        }
    }
}

pub(super) struct Ctx<'a> {
    /// Name clashes reach outside the walk's scope (a later sibling, the other
    /// `if` arm), so the whole definition stays in hand.
    definition: &'a AutomationDefinition,
    /// Every (stepId, output) produced anywhere in the definition, for
    /// distinguishing "comes later" from "no longer exists".
    all_produced: HashMap<(String, String), TokenInfo>,
    /// Pre-order position of every step id.
    order: HashMap<String, usize>,
    errors: Vec<ValidationError>,
}

impl Ctx<'_> {
    pub(super) fn push(&mut self, step_id: &str, message: String) {
        self.errors.push(ValidationError::on_step(step_id, message));
    }

    fn warn(&mut self, step_id: &str, message: String) {
        self.errors.push(ValidationError {
            level: ValidationLevel::Warning,
            ..ValidationError::on_step(step_id, message)
        });
    }
}

fn automation_error(message: &str) -> ValidationError {
    ValidationError {
        step_id: None,
        level: ValidationLevel::Error,
        message: message.to_string(),
    }
}

pub fn validate(definition: &AutomationDefinition) -> Vec<ValidationError> {
    let mut errors = Vec::new();
    if definition.steps.is_empty() {
        errors.push(automation_error("Add at least one step."));
    }

    validate_step_ids(definition, &mut errors);

    let mut order = HashMap::new();
    let mut position = 0usize;
    for_each_step(&definition.steps, &mut |step| {
        order.entry(step.id().to_string()).or_insert(position);
        position += 1;
    });
    let mut all_produced = HashMap::new();
    for_each_step(&definition.steps, &mut |step| {
        for token in step_produces(step) {
            all_produced
                .entry((token.step_id.clone(), token.output.clone()))
                .or_insert(token);
        }
    });

    let mut ctx = Ctx {
        definition,
        all_produced,
        order,
        errors,
    };
    let mut scope = builtin_tokens();
    scope.extend(trigger_tokens(&definition.triggers));
    walk_scoped(
        &definition.steps,
        &mut scope,
        1,
        &mut |step, scope, concurrency| check_scoped_step(step, scope, &mut ctx, concurrency),
    );
    super::validate_breaks::check_breaks(&definition.steps, &mut ctx);
    ctx.errors
}

fn for_each_step<'a>(steps: &'a [Step], visit: &mut dyn FnMut(&'a Step)) {
    for step in steps {
        visit(step);
        for body in step.child_bodies() {
            for_each_step(body, visit);
        }
    }
}

fn lookup<'a>(scope: &'a [TokenInfo], token_ref: &TokenRef) -> Option<&'a TokenInfo> {
    scope
        .iter()
        .rev()
        .find(|t| t.step_id == token_ref.step_id && t.output == token_ref.output)
}

/// Checks one step against the scope it sees and returns the concurrency
/// factor its bodies inherit. `enclosing_concurrency` is the product of every
/// enclosing concurrent Repeat's own factor — the nested-fan-out cap needs it,
/// since a Repeat two levels deep multiplies with BOTH ancestors, not just its
/// immediate parent.
fn check_scoped_step(
    step: &Step,
    scope: &[TokenInfo],
    ctx: &mut Ctx<'_>,
    enclosing_concurrency: u32,
) -> u32 {
    let scope = &*scope_of(step, scope);
    let names = build_variable_namespace(scope);
    for token_ref in step_refs(step) {
        check_ref(step, token_ref, scope, ctx);
    }
    // A warning, not an error: the interpreter leaves an unresolved `$name`
    // literal (tokens::substitute), so a prompt saying `cd $HOME && pnpm
    // build` runs exactly as written. Blocking the save on it made a
    // legitimate shell command unsaveable.
    for name in unresolved_variable_names(step, &names) {
        ctx.warn(
            step.id(),
            format!("This step uses ${name}, but no earlier step defines it."),
        );
    }
    check_step(step, scope, ctx, enclosing_concurrency)
}

fn check_ref(step: &Step, token_ref: &TokenRef, scope: &[TokenInfo], ctx: &mut Ctx) {
    if token_ref.step_id == TOKEN_STEP_BUILTIN {
        return;
    }
    if lookup(scope, token_ref).is_some() {
        return;
    }
    let message = if token_ref.step_id == TOKEN_STEP_CURRENT {
        "The \"Current item\" value only exists inside a Repeat block.".to_string()
    } else if let Some(found) = ctx
        .all_produced
        .get(&(token_ref.step_id.clone(), token_ref.output.clone()))
    {
        let producer = ctx.order.get(&found.step_id);
        let consumer = ctx.order.get(step.id());
        if matches!((producer, consumer), (Some(p), Some(c)) if p > c) {
            format!(
                "This step uses \"{}\" from \"{}\", which comes later — move that step above this one.",
                found.label, found.source
            )
        } else {
            format!(
                "This step uses \"{}\" from \"{}\", which isn't available here.",
                found.label, found.source
            )
        }
    } else {
        "This step uses a value that no longer exists — pick a new one.".to_string()
    };
    ctx.push(step.id(), message);
}
