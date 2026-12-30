//! Which steps and triggers of an edited definition are still the saved ones.

use std::collections::HashMap;

use crate::tokens::variables::{
    NameIndex, NameMap, NameTarget, build_name_index, extract_variable_refs,
};

use super::automation::AutomationDefinition;
use super::step::Step;
use super::template::{ChipPart, ChipText};
use super::token::{TOKEN_STEP_CURRENT, TokenRef};
use super::trigger::Trigger;
use super::validate::for_each_step;

pub(super) struct SavedParts<'a> {
    triggers: &'a [Trigger],
    steps: HashMap<&'a str, &'a Step>,
    names: NameIndex,
    edited_names: NameIndex,
}

impl<'a> SavedParts<'a> {
    pub(super) fn new(edited: &AutomationDefinition, saved: &'a AutomationDefinition) -> Self {
        let mut steps = HashMap::new();
        for_each_step(&saved.steps, &mut |step| {
            steps.insert(step.id(), step);
        });
        Self {
            triggers: &saved.triggers,
            steps,
            names: build_name_index(saved),
            edited_names: build_name_index(edited),
        }
    }

    pub(super) fn has_trigger(&self, trigger: &Trigger) -> bool {
        self.triggers.contains(trigger)
    }

    /// The saved step, when `step` still has the same content of its own. What
    /// its nested steps hold is their own change.
    pub(super) fn same_step(&self, step: &Step) -> Option<&'a Step> {
        let saved = *self.steps.get(step.id())?;
        let same = own_content(step, &self.edited_names) == own_content(saved, &self.names);
        same.then_some(saved)
    }
}

/// A step without what the editor rewrites on every save: minted output names,
/// the automation's project, and `$name` text that becomes a token.
fn own_content(step: &Step, names: &NameIndex) -> Step {
    let no_names = NameMap::new();
    let names = names.get(step.id()).unwrap_or(&no_names);
    let mut own = step.clone();
    match &mut own {
        Step::AskAgent(s) => {
            s.output_name = None;
            s.project_id = None;
            s.prompt = with_tokens(&s.prompt, names);
            if let Some(worktree) = &mut s.worktree {
                worktree.branch_name = with_tokens(&worktree.branch_name, names);
            }
        }
        Step::AskMe(s) => s.output_name = None,
        Step::RunAction(s) => {
            s.output_name = None;
            for value in s.params.values_mut() {
                *value = with_tokens(value, names);
            }
        }
        Step::Notify(s) => s.message = with_tokens(&s.message, names),
        Step::SetVariable(s) => s.value = with_tokens(&s.value, names),
        Step::If(s) => {
            s.then.clear();
            s.otherwise.clear();
        }
        Step::Repeat(s) => s.steps.clear(),
        Step::Loop(s) => s.steps.clear(),
        Step::Retry(s) => s.steps.clear(),
        Step::Parallel(s) => s.branches.clear(),
        Step::Wait(_) | Step::Break(_) => {}
    }
    own
}

fn with_tokens(parts: &ChipText, names: &NameMap) -> ChipText {
    let mut out = ChipText::new();
    let mut literal = String::new();
    for part in parts {
        let text = match part {
            ChipPart::Text(text) => text,
            ChipPart::Token { token } => {
                push_token(&mut out, &mut literal, token.clone());
                continue;
            }
        };
        let mut cursor = 0;
        for variable in extract_variable_refs(text) {
            let Some(target) = names.get(&variable.name) else {
                continue;
            };
            literal.push_str(&text[cursor..variable.start]);
            push_token(&mut out, &mut literal, token_for(target, &variable.path));
            cursor = variable.end;
        }
        literal.push_str(&text[cursor..]);
    }
    if !literal.is_empty() {
        out.push(ChipPart::Text(literal));
    }
    out
}

fn push_token(out: &mut ChipText, literal: &mut String, token: TokenRef) {
    if !literal.is_empty() {
        out.push(ChipPart::Text(std::mem::take(literal)));
    }
    out.push(ChipPart::Token { token });
}

fn token_for(target: &NameTarget, path: &[String]) -> TokenRef {
    let mut token = match target {
        NameTarget::Ref(token) => token.clone(),
        NameTarget::CurrentItem => TokenRef {
            step_id: TOKEN_STEP_CURRENT.to_string(),
            output: "item".to_string(),
            field: None,
        },
    };
    if !path.is_empty() {
        token.field = Some(path.join("."));
    }
    token
}
