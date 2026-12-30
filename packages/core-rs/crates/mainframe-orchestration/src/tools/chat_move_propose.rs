//! `chat_move_propose`: an agent suggests continuing its own chat on another
//! worker or with another project member. Nothing moves: the user confirms or
//! declines. Never offered to a bot.

use mainframe_types::session_move::{
    MAX_MOVE_NEXT_STEP_CHARS, MAX_MOVE_REASON_CHARS, MoveTarget, NewMoveRequest,
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{Validate, check_len, object_schema, parse_args};
use crate::service::OrchestrationService;

const MAX_NAME_CHARS: usize = 128;

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Suggest moving this chat",
        description: "Suggest continuing this chat on another of the user's workers or with \
            another project member. Nothing moves: the user reviews the suggestion and confirms \
            or declines it. Call it only at a safe point, with no edit or command half done, \
            then end your turn. Omit `to` to let the user choose. A new message in the chat \
            withdraws the suggestion. While one waits, calling again returns it unchanged.",
        input_schema: object_schema(
            json!({
                "to": {
                    "type": "object",
                    "description": "The destination, as the user named it.",
                    "properties": {
                        "kind": {
                            "type": "string",
                            "enum": ["worker", "member"],
                            "description": "A worker (one of the user's machines) or a project member."
                        },
                        "name": { "type": "string", "minLength": 1, "maxLength": MAX_NAME_CHARS }
                    },
                    "required": ["kind", "name"],
                    "additionalProperties": false
                },
                "reason": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_MOVE_REASON_CHARS,
                    "description": "Why to move now. The user reads it."
                },
                "nextStep": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_MOVE_NEXT_STEP_CHARS,
                    "description": "What to do first after the move."
                }
            }),
            &["reason"],
        ),
        read_only: false,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    to: Option<MoveTarget>,
    reason: String,
    next_step: Option<String>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        if let Some(to) = &self.to {
            check_len("to.name", to.name.trim(), 1, MAX_NAME_CHARS)?;
        }
        check_len("reason", self.reason.trim(), 1, MAX_MOVE_REASON_CHARS)?;
        self.next_step.as_deref().map_or(Ok(()), |step| {
            check_len("nextStep", step.trim(), 1, MAX_MOVE_NEXT_STEP_CHARS)
        })
    }
}

impl From<Input> for NewMoveRequest {
    fn from(input: Input) -> Self {
        Self {
            target: input.to.map(|to| MoveTarget {
                kind: to.kind,
                name: to.name.trim().to_owned(),
            }),
            reason: input.reason.trim().to_owned(),
            next_step: input.next_step.map(|step| step.trim().to_owned()),
        }
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    let id = svc.move_requests.propose(&caller.id, input.into()).await?;
    Ok(json!({
        "requestId": id,
        "status": "pending",
        "note": "Waiting for the user. Nothing has moved. End your turn.",
    }))
}

#[cfg(test)]
#[path = "chat_move_propose_tests.rs"]
mod tests;
