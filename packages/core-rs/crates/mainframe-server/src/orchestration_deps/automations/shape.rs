//! What an assistant proposes, as an automation, and an automation as the assistant reads it.

use mainframe_automations::AutomationSummary;
use mainframe_automations::domain::{
    AskAgentStep, AutomationCreateInput, AutomationDefinition, AutomationScope, ChipPart, OnMissed,
    SchedulePattern, ScheduleTrigger, Step, Trigger,
};
use mainframe_orchestration::errors::PortError;
use mainframe_orchestration::ports::{AutomationRequest, AutomationView};

use super::{internal, refuse};

/// The one question an automation asks, when that is all it does.
fn question(definition: &AutomationDefinition) -> Option<&AskAgentStep> {
    match definition.steps.as_slice() {
        [Step::AskAgent(step)] => {
            let plain = |part: &ChipPart| matches!(part, ChipPart::Text(_));
            step.prompt.iter().all(plain).then_some(step)
        }
        _ => None,
    }
}

fn words(step: &AskAgentStep) -> String {
    let text = step.prompt.iter().filter_map(|part| match part {
        ChipPart::Text(text) => Some(text.as_str()),
        ChipPart::Token { .. } => None,
    });
    text.collect()
}

pub(super) fn view(automation: AutomationSummary) -> AutomationView {
    let next = automation
        .next_run_at
        .and_then(chrono::DateTime::from_timestamp_millis)
        .map(|at| at.with_timezone(&chrono::Local).to_rfc3339());
    AutomationView {
        triggers: serde_json::json!(automation.definition.triggers),
        prompt: question(&automation.definition).map(words),
        automation_id: automation.id,
        name: automation.name,
        project_id: automation.project_id,
        enabled: automation.enabled,
        next_run_at: next,
    }
}

pub(super) fn input_of(automation: &AutomationSummary) -> AutomationCreateInput {
    AutomationCreateInput {
        name: automation.name.clone(),
        description: automation.description.clone(),
        scope: automation.scope,
        project_id: automation.project_id.clone(),
        definition: automation.definition.clone(),
    }
}

fn schedule_of(request: &AutomationRequest) -> Result<Option<SchedulePattern>, PortError> {
    let schedule = request.schedule.clone();
    schedule
        .map(serde_json::from_value)
        .transpose()
        .map_err(|error| refuse(format!("schedule: {error}")))
}

pub(super) fn new_automation(
    request: &AutomationRequest,
    project: String,
    provider: String,
) -> Result<AutomationCreateInput, PortError> {
    let schedule = schedule_of(request)?.ok_or_else(|| refuse("Say when it runs."))?;
    let step = serde_json::from_value(serde_json::json!({
        "id": nanoid::nanoid!(),
        "prompt": [request.prompt.clone().unwrap_or_default()],
        "adapterId": provider,
        "projectId": project,
    }));
    Ok(AutomationCreateInput {
        name: request.name.clone().unwrap_or_default(),
        description: None,
        scope: AutomationScope::Project,
        project_id: Some(project),
        definition: AutomationDefinition {
            triggers: vec![Trigger::Schedule(ScheduleTrigger {
                id: nanoid::nanoid!(),
                schedule,
                on_missed: OnMissed::RunOnce,
            })],
            steps: vec![Step::AskAgent(step.map_err(internal)?)],
        },
    })
}

pub(super) fn changed(
    request: &AutomationRequest,
    mut input: AutomationCreateInput,
) -> Result<AutomationCreateInput, PortError> {
    const BY_HAND: &str = "The user can change it in Automations.";
    if let Some(name) = &request.name {
        input.name.clone_from(name);
    }
    if let Some(prompt) = &request.prompt {
        if question(&input.definition).is_none() {
            return Err(refuse(format!(
                "It does more than ask one question. {BY_HAND}"
            )));
        }
        if let [Step::AskAgent(step)] = input.definition.steps.as_mut_slice() {
            step.prompt = vec![ChipPart::Text(prompt.clone())];
        }
    }
    if let Some(schedule) = schedule_of(request)? {
        let [Trigger::Schedule(trigger)] = input.definition.triggers.as_mut_slice() else {
            return Err(refuse(format!(
                "It doesn't start on one schedule. {BY_HAND}"
            )));
        };
        trigger.schedule = schedule;
    }
    Ok(input)
}
