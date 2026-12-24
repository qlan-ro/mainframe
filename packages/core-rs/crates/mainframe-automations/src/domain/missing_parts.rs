//! What a definition still leaves empty (the TypeScript copy is
//! packages/types/src/automation-domain/missing-parts.ts; the shared cases are
//! packages/types/fixtures/automations/missing-parts.json).
//!
//! An empty part blocks a new automation and an added or changed step. A step
//! that was saved with the same part empty and is otherwise untouched only
//! warns, so an old automation stays editable.

use crate::actions::{ActionField, ActionManifest, known_manifest};

use super::automation::AutomationDefinition;
use super::comparators::needs_value;
use super::condition::{ConditionRow, ConditionValue};
use super::issue::{ValidationError, ValidationLevel};
use super::saved_steps::SavedParts;
use super::step::Step;
use super::step_verbs::{AskAgentStep, AskMeStep, ExpectedOutputType, RunActionStep};
use super::template::ChipPart;
use super::trigger::{SchedulePattern, Trigger};
use super::validate::for_each_step;

pub(crate) fn missing_parts(
    definition: &AutomationDefinition,
    saved: Option<&AutomationDefinition>,
) -> Vec<ValidationError> {
    let kept = saved.map(|saved| SavedParts::new(definition, saved));
    let level = |unchanged: bool| {
        if unchanged {
            ValidationLevel::Warning
        } else {
            ValidationLevel::Error
        }
    };
    let mut issues = Vec::new();
    for trigger in &definition.triggers {
        if let Some(message) = trigger_gap(trigger) {
            let unchanged = kept.as_ref().is_some_and(|kept| kept.has_trigger(trigger));
            let message = message.to_string();
            issues.push(ValidationError::trigger(
                trigger.id(),
                level(unchanged),
                message,
            ));
        }
    }
    for_each_step(&definition.steps, &mut |step| {
        let gaps = step_gaps(step);
        if gaps.is_empty() {
            return;
        }
        let before = kept.as_ref().and_then(|kept| kept.same_step(step));
        let before = before.map(step_gaps).unwrap_or_default();
        for message in gaps {
            let level = level(before.contains(&message));
            issues.push(ValidationError::step(step.id(), level, message));
        }
    });
    issues
}

fn trigger_gap(trigger: &Trigger) -> Option<&'static str> {
    let Trigger::Schedule(schedule) = trigger else {
        return None;
    };
    let no_time = "Pick a time for the schedule.";
    match &schedule.schedule {
        SchedulePattern::Once(once) if blank(&once.at) => {
            Some("Pick a date and time for the one-off run.")
        }
        SchedulePattern::Weekly(weekly) if weekly.days.is_empty() => {
            Some("Pick a day for the schedule.")
        }
        SchedulePattern::Weekly(weekly) if blank(&weekly.at) => Some(no_time),
        SchedulePattern::Daily(daily) if blank(&daily.at) => Some(no_time),
        SchedulePattern::Weekdays(weekdays) if blank(&weekdays.at) => Some(no_time),
        SchedulePattern::EveryNHours(every) if every.n == 0 => Some("Pick how often this runs."),
        _ => None,
    }
}

fn step_gaps(step: &Step) -> Vec<String> {
    let mut gaps = Vec::new();
    let mut need = |missing: bool, message: &str| {
        if missing {
            gaps.push(message.to_string());
        }
    };
    match step {
        Step::Notify(s) => need(blank_text(&s.message), "Write the message to send."),
        Step::SetVariable(s) => need(blank_text(&s.value), "Fill in the value."),
        Step::If(s) => {
            need(s.conditions.is_empty(), "Add a condition.");
            need(any_value_missing(&s.conditions), VALUE_MISSING);
            let no_steps = s.then.is_empty() && s.otherwise.is_empty();
            need(no_steps, "Add a step under Then or Otherwise.");
        }
        Step::Loop(s) => {
            need(any_value_missing(&s.conditions), VALUE_MISSING);
            need(s.steps.is_empty(), NO_STEPS);
        }
        Step::Repeat(s) => need(s.steps.is_empty(), NO_STEPS),
        Step::Retry(s) => need(s.steps.is_empty(), NO_STEPS),
        Step::Parallel(s) => {
            let empty_branch = s.branches.iter().any(Vec::is_empty);
            need(empty_branch, "Add a step to every branch.");
        }
        Step::AskAgent(s) => gaps = agent_gaps(s),
        Step::AskMe(s) => gaps = form_gaps(s),
        Step::RunAction(s) => gaps = action_gaps(s),
        Step::Wait(_) | Step::Break(_) => {}
    }
    gaps
}

const VALUE_MISSING: &str = "Fill in what to compare with.";
const NO_STEPS: &str = "Add a step inside this block.";

fn agent_gaps(step: &AskAgentStep) -> Vec<String> {
    let mut gaps = Vec::new();
    if blank_text(&step.prompt) {
        gaps.push("Write what the agent should do.".to_string());
    }
    if let Some(worktree) = &step.worktree
        && blank_text(&worktree.branch_name)
    {
        gaps.push("Name the branch for the worktree.".to_string());
    }
    for output in step.expects.iter().flatten() {
        let no_options = output.options.as_deref().is_none_or(<[String]>::is_empty);
        if blank(&output.key) {
            gaps.push("An expected result needs a name.".to_string());
        } else if output.output_type == ExpectedOutputType::Choice && no_options {
            gaps.push(format!("\"{}\" is a choice with no options.", output.key));
        }
    }
    gaps
}

fn form_gaps(step: &AskMeStep) -> Vec<String> {
    let mut gaps = Vec::new();
    if blank(&step.title) {
        gaps.push("Give the form a title.".to_string());
    }
    if step.fields.is_empty() {
        gaps.push("Add a field to the form.".to_string());
    }
    for field in &step.fields {
        // A field without a label shows its key. A label cleared in the editor is unfinished.
        let cleared = field.label.as_deref().is_some_and(blank);
        if cleared && !field.key.is_empty() {
            gaps.push("A form field needs a label.".to_string());
        }
        if field.show_when.as_ref().is_some_and(|w| blank(&w.equals)) {
            let name = field.label.as_deref().filter(|label| !blank(label));
            let name = name.unwrap_or(&field.key);
            gaps.push(format!("Fill in when to show \"{name}\"."));
        }
    }
    gaps
}

fn action_gaps(step: &RunActionStep) -> Vec<String> {
    let Some(manifest) = known_manifest(&step.action_id) else {
        return Vec::new();
    };
    manifest
        .fields
        .iter()
        .filter(|field| is_needed(field, step, manifest))
        .filter(|field| step.params.get(&field.key).is_none_or(|p| blank_text(p)))
        .map(|field| format!("Fill in \"{}\".", field.label))
        .collect()
}

/// A field shown for one choice only is never `required` in the schema, but the
/// action cannot run that choice without it.
fn is_needed(field: &ActionField, step: &RunActionStep, manifest: &ActionManifest) -> bool {
    if let Some(when) = &field.show_when {
        let chosen = step.params.get(&when.key).and_then(|value| value.first());
        return matches!(chosen, Some(ChipPart::Text(text)) if *text == when.equals);
    }
    let required = manifest.params_schema["required"].as_array();
    required.is_some_and(|keys| keys.iter().any(|key| key == field.key.as_str()))
}

fn any_value_missing(conditions: &[ConditionRow]) -> bool {
    conditions.iter().any(|row| {
        needs_value(row.comparator)
            && match &row.value {
                None => true,
                Some(ConditionValue::Text(text)) => blank(text),
                Some(ConditionValue::List(items)) => items.is_empty(),
                Some(ConditionValue::Number(_)) => false,
            }
    })
}

fn blank(text: &str) -> bool {
    text.trim().is_empty()
}

fn blank_text(parts: &[ChipPart]) -> bool {
    parts
        .iter()
        .all(|part| matches!(part, ChipPart::Text(text) if blank(text)))
}
