//! The one line a phone shows about a failed run: which step, and why.

use crate::actions::known_manifest;
use crate::domain::{Step, find_step_by_id};
use crate::ports::FailureNotice;
use crate::store::{AutomationCheckpoint, RunRecord, StepStatus};

pub(super) fn failure_notice(run: &RunRecord, automation_name: &str) -> FailureNotice {
    let error = run.checkpoint.error.as_deref().unwrap_or_default();
    let reason = error.lines().next().unwrap_or_default();
    let step = failed_step(&run.checkpoint);
    let body = match (step, reason) {
        (Some(step), "") => step,
        (Some(step), reason) => format!("{step}: {reason}"),
        (None, "") => "It stopped before its first step.".to_string(),
        (None, reason) => reason.to_string(),
    };
    FailureNotice {
        run_id: run.id.clone(),
        automation_id: run.automation_id.clone(),
        title: format!("{automation_name} failed"),
        body,
    }
}

/// "Step 3, HTTP request". A block that retried keeps a record too, so the step in it goes first. A step inside a block goes by the number of that block.
fn failed_step(checkpoint: &AutomationCheckpoint) -> Option<String> {
    let steps = &checkpoint.definition.steps;
    let failed = checkpoint.steps.values().filter(|entry| {
        entry.status == StepStatus::Failed
            && entry.error.is_some()
            && entry.error == checkpoint.error
    });
    let id = &failed
        .max_by_key(|entry| (!entry.kind.is_engine_marker(), entry.finished_at))?
        .step_id;
    let step = find_step_by_id(steps, id)?;
    let holds = |outer: &Step| find_step_by_id(std::slice::from_ref(outer), id).is_some();
    let number = steps.iter().position(holds)? + 1;
    Some(format!("Step {number}, {}", label(step)))
}

fn label(step: &Step) -> &str {
    match step {
        Step::AskAgent(_) => "Ask agent",
        Step::AskMe(step) if !step.title.is_empty() => &step.title,
        Step::AskMe(_) => "Ask me",
        Step::RunAction(step) => {
            known_manifest(&step.action_id).map_or("Run an action", |manifest| manifest.title)
        }
        Step::Notify(_) => "Notify me",
        Step::SetVariable(_) => "Set value",
        Step::Wait(_) => "Wait",
        Step::If(_) => "If … otherwise",
        Step::Repeat(_) => "Repeat for each",
        Step::Loop(_) => "Repeat while / until",
        Step::Retry(_) => "Retry on failure",
        Step::Parallel(_) => "Run in parallel",
        Step::Break(_) => "Stop the loop",
    }
}
