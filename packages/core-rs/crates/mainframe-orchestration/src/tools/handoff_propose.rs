//! `handoff_propose`: the coordinator of a project's Home proposes one question
//! for a private specialist. Nothing runs: the member approves it once or
//! declines it in Home. Offered only to a current Home.

use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{Validate, check_len, object_schema, parse_args};
use crate::ports::HandoffRequest;
use crate::service::OrchestrationService;

const MAX_NAME_CHARS: usize = 64;
const MAX_QUESTION_CHARS: usize = 20_000;

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Propose a handoff to a specialist",
        description: "Propose asking one of this project's private specialists a question. \
            Nothing is sent: the user sees the specialist and the exact question in this \
            conversation and approves or declines it. Only the question travels, so make it \
            self-contained. A specialist set to Manual refuses proposals; tell the user they \
            can ask it directly. Proposing the same question again returns the pending proposal.",
        input_schema: object_schema(
            json!({
                "specialist": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_NAME_CHARS,
                    "description": "The specialist's name, as the project lists it."
                },
                "question": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_QUESTION_CHARS,
                    "description": "The exact question the specialist would receive."
                }
            }),
            &["specialist", "question"],
        ),
        read_only: false,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    specialist: String,
    question: String,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_len("specialist", self.specialist.trim(), 1, MAX_NAME_CHARS)?;
        check_len("question", self.question.trim(), 1, MAX_QUESTION_CHARS)
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    let proposal = svc
        .handoffs
        .propose(HandoffRequest {
            home_chat_id: caller.id,
            specialist: input.specialist.trim().to_owned(),
            question: input.question.trim().to_owned(),
        })
        .await?;
    Ok(json!({
        "proposalId": proposal.id,
        "specialist": proposal.specialist,
        "status": "pending",
        "note": "Waiting for the user to approve or decline in Home. Nothing has been sent.",
    }))
}

#[cfg(test)]
#[path = "handoff_propose_tests.rs"]
mod tests;
