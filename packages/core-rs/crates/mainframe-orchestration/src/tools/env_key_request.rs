//! `env_key_request`: a program needs a key in its environment. The person
//! types it into Mainframe, which writes it to `.env.local`. The answer comes
//! as a message, so the call doesn't wait.

use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{ErrorCode, ToolError};
use crate::input::{Validate, check_len, object_schema, parse_args, string_schema};
use crate::service::OrchestrationService;

const NAME_MAX: usize = 128;
const AUTOMATION: &str = "An automation run can't wait for a key. Name the missing key in your \
    answer, so the user can add it to .env.local before the next run.";

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Ask for a key a program needs",
        description: "Ask the user for a secret that a program reads from its environment, such \
            as a key that tests or a server need. Mainframe shows them one field, writes \
            NAME=value into .env.local in the folder you work in, makes sure that Git ignores \
            the file, and tells you in a message. You never see the value: don't open or print \
            the file. End your turn after this call. To call an HTTPS API yourself, use \
            credential_request instead.",
        input_schema: object_schema(
            json!({ "name": string_schema(NAME_MAX, "The variable's name, such as POSTBOX_KEY.") }),
            &["name"],
        ),
        read_only: false,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    name: String,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_len("name", &self.name, 1, NAME_MAX)?;
        let takes = |c: char| c.is_ascii_alphanumeric() || c == '_';
        if self.name.starts_with(|c: char| c.is_ascii_digit()) || !self.name.chars().all(takes) {
            return Err(ToolError::invalid(
                "name must be letters, digits and _, and not start with a digit",
            ));
        }
        Ok(())
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    // Its run takes the end of this turn for the result, so an answer would come too late.
    if caller.in_automation_run {
        return Err(ToolError::new(ErrorCode::CredentialUnavailable, AUTOMATION));
    }
    let store = &svc.stored_credentials;
    store.ask_env_key(&caller.id, &input.name).await?;
    Ok(json!({
        "status": "asked",
        "note": "The user sees the field now. End your turn: a message says when they answered.",
    }))
}
