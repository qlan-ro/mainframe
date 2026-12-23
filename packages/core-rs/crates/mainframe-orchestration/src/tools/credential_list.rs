//! `credential_list`: the credentials the user stored for agents, without
//! their values.

use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{Validate, object_schema, parse_args};
use crate::service::OrchestrationService;

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "List stored credentials",
        description: "List the credentials the user stored in Mainframe for agents: name, allowed \
            hosts and whether each one may only read (GET and HEAD) or also write. Values are \
            never shown. approved says what this chat may already do; null means that \
            credential_request will ask the user first.",
        input_schema: object_schema(json!({}), &[]),
        read_only: true,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        Ok(())
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let Input {} = parse_args(args)?;
    let caller = svc.caller_chat(ctx).await?;
    let found = svc.stored_credentials.list(&caller.id).await?;
    Ok(json!({ "credentials": found }))
}
