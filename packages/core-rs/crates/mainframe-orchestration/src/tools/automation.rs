//! `automation_list` and `automation_propose`: what an assistant does with the person's
//! automations. Nothing changes before the person confirms it on the card. Offered only to a
//! coordinator or a personal assistant.

use std::sync::Arc;

use mainframe_types::automation::AutomationProposalAction as Action;
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{Validate, check_len, check_opt_id, id_schema, object_schema, parse_args};
use crate::ports::{AssistantAutomations, AutomationRequest, ChatView};
use crate::service::OrchestrationService;

const MAX_NAME_CHARS: usize = 80;
/// The card shows all of it.
const MAX_PROMPT_CHARS: usize = 4_000;

pub(super) fn list_definition() -> ToolDef {
    ToolDef {
        title: "List automations",
        description: "List the user's automations: what each one asks, when it runs and whether \
            it is on. A project's coordinator sees that project's.",
        input_schema: object_schema(json!({}), &[]),
        read_only: true,
        destructive: false,
        idempotent: true,
    }
}

pub(super) fn propose_definition() -> ToolDef {
    ToolDef {
        title: "Propose an automation",
        description: "Propose creating an automation that asks an agent one question on a \
            schedule, or changing, turning on, turning off or deleting an existing one. Nothing \
            happens yet: the user sees a card under your reply and confirms or declines it. They \
            can't edit it there: they tell you what to change, and you propose it again. The call \
            returns at once, so point to the card in one short sentence and end your turn. The \
            card shows the question, the schedule and the rest: don't repeat them. Each result \
            comes back to this conversation. A new proposal for the same automation, or for a new \
            one with the same name, replaces the one still waiting. Get automation ids from \
            automation_list. create needs name, prompt and schedule, and projectId from a \
            personal assistant. change needs automationId and only what changes.",
        input_schema: object_schema(
            json!({
                "action": { "enum": ["create", "change", "turn_on", "turn_off", "delete"] },
                "automationId": id_schema("The automation to change, turn on, turn off or delete."),
                "projectId": id_schema("The project it runs in, for create. A coordinator's is its own."),
                "name": {
                    "type": "string", "minLength": 1, "maxLength": MAX_NAME_CHARS,
                    "description": "A short name that says what it does, such as \"Check the open PRs\"."
                },
                "prompt": {
                    "type": "string", "minLength": 1, "maxLength": MAX_PROMPT_CHARS,
                    "description": "What the agent is asked each time. It sees nothing of this \
                        conversation, and the user reads it on the card: keep it short and complete."
                },
                "schedule": schedule_schema(),
            }),
            &["action"],
        ),
        read_only: false,
        destructive: false,
        idempotent: true,
    }
}

fn schedule_schema() -> Value {
    json!({
        "type": "object",
        "description": "When it runs, in the user's local time. daily and weekdays take at; weekly \
            takes days and at; every_n_hours takes n; once takes at with a date.",
        "properties": {
            "type": { "enum": ["daily", "weekdays", "weekly", "every_n_hours", "once"] },
            "at": { "type": "string", "description": "HH:MM, or YYYY-MM-DDTHH:MM for once." },
            "days": {
                "type": "array", "items": { "type": "integer", "minimum": 0, "maximum": 6 },
                "description": "0 is Sunday."
            },
            "n": { "enum": [1, 2, 3, 4, 6, 8, 12] }
        },
        "required": ["type"],
        "additionalProperties": false
    })
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ListInput {}

impl Validate for ListInput {
    fn validate(&self) -> Result<(), ToolError> {
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ProposeInput {
    action: Action,
    automation_id: Option<String>,
    project_id: Option<String>,
    name: Option<String>,
    prompt: Option<String>,
    schedule: Option<Value>,
}

impl Validate for ProposeInput {
    fn validate(&self) -> Result<(), ToolError> {
        check_opt_id("automationId", self.automation_id.as_deref())?;
        check_opt_id("projectId", self.project_id.as_deref())?;
        if let Some(name) = &self.name {
            check_len("name", name.trim(), 1, MAX_NAME_CHARS)?;
        }
        if let Some(prompt) = &self.prompt {
            check_len("prompt", prompt.trim(), 1, MAX_PROMPT_CHARS)?;
        }
        let edits = self.name.is_some() || self.prompt.is_some() || self.schedule.is_some();
        let creates = self.action == Action::Create;
        if creates == self.automation_id.is_some() {
            return Err(ToolError::invalid(
                "Give automationId for every action but create.",
            ));
        }
        if !creates && self.project_id.is_some() {
            return Err(ToolError::invalid("projectId is only for create."));
        }
        if creates && (self.name.is_none() || self.prompt.is_none() || self.schedule.is_none()) {
            return Err(ToolError::invalid(
                "create needs name, prompt and schedule.",
            ));
        }
        match self.action {
            Action::Create => Ok(()),
            Action::Change if edits => Ok(()),
            Action::Change => Err(ToolError::invalid("Say what changes.")),
            _ if edits => Err(ToolError::invalid(
                "name, prompt and schedule are only for create and change.",
            )),
            _ => Ok(()),
        }
    }
}

/// The automations `caller` may work with, if it is an assistant. A run never is one, and is
/// refused here as well.
async fn automations_for(
    svc: &OrchestrationService,
    caller: &ChatView,
) -> Result<Arc<dyn AssistantAutomations>, ToolError> {
    if caller.in_automation_run || !svc.handoffs.is_home(&caller.id).await? {
        return Err(ToolError::invalid(
            "Only a project's coordinator or the personal assistant can work with automations.",
        ));
    }
    let automations = svc.automations.get().cloned();
    automations.ok_or_else(|| ToolError::invalid("Automations are unavailable here."))
}

pub(super) async fn run_list(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let ListInput {} = parse_args(args)?;
    let caller = svc.caller_chat(ctx).await?;
    let automations = automations_for(svc, &caller).await?;
    Ok(json!({ "automations": automations.list(&caller.id).await? }))
}

pub(super) async fn run_propose(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: ProposeInput = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    let automations = automations_for(svc, &caller).await?;
    let trimmed = |text: Option<String>| text.map(|text| text.trim().to_owned());
    let proposed = automations
        .propose(AutomationRequest {
            chat_id: caller.id,
            action: input.action,
            automation_id: input.automation_id,
            project_id: input.project_id,
            name: trimmed(input.name),
            prompt: trimmed(input.prompt),
            schedule: input.schedule,
        })
        .await?;
    Ok(json!({
        "proposalId": proposed.id,
        "name": proposed.name,
        "status": "pending",
        "note": "Waiting for the user to confirm on the card. Nothing has changed yet.",
    }))
}

#[cfg(test)]
#[path = "automation_tests.rs"]
mod tests;
