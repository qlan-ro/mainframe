//! `computer_status`, `computer_request_app` and `computer_release`: ask a
//! person for one Mac app, and give it back.

use std::sync::Arc;
use std::time::Duration;

use mainframe_computer::protocol::AppTarget;
use mainframe_computer::{AppRequest, ComputerUse, Provider};
use mainframe_types::computer::{ComputerMode, ComputerState};
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::computer_access::{ComputerAccess, check_mode};
use crate::errors::ToolError;
use crate::input::{Validate, object_schema, parse_args};
use crate::policy::MAX_SINGLE_WAIT_MS;
use crate::ports::ChatView;
use crate::service::OrchestrationService;

const MAX_BUNDLE_ID: usize = 255;
const MAX_PATH: usize = 1_024;

pub(super) fn status_definition() -> ToolDef {
    ToolDef {
        title: "Computer Use status",
        description: "Where Computer Use stands for this chat: off, helperMissing, \
            helperIncompatible, unconfirmed (the user has to answer the panel on their Mac), \
            permissionMissing, ready, waitingForApproval, active (with the app and mode), stopped (with the reason) or disconnected. After stopped or \
            disconnected, ask the user before you request the app again.",
        input_schema: object_schema(json!({}), &[]),
        read_only: true,
        destructive: false,
        idempotent: true,
    }
}

pub(super) fn app_schema() -> Value {
    json!({
        "type": "string",
        "minLength": 1,
        "maxLength": MAX_PATH,
        "description": "A bundle ID (com.example.App) or the absolute path of an .app."
    })
}

pub(super) fn request_definition() -> ToolDef {
    ToolDef {
        title: "Ask to use a Mac app",
        description: "Ask the user to let this chat see, or see and control, one Mac app, for \
            example the app this project builds, to test it. The user answers in a macOS panel, \
            unless they always allow the app. \
            Only one app at a time: asking again gives back the one you have. Waits under a \
            minute; on waitingForApproval call again with the same arguments, or end your turn. \
            If the user says no, don't ask again. Never possible: Mainframe, terminals, code \
            editors, password managers, System Settings and macOS's own dialogs.",
        input_schema: object_schema(
            json!({
                "app": app_schema(),
                "mode": {
                    "enum": ["seeOnly", "seeAndControl"],
                    "description": "Default seeOnly. Plan mode allows only seeOnly."
                }
            }),
            &["app"],
        ),
        read_only: false,
        destructive: false,
        idempotent: false,
    }
}

pub(super) fn release_definition() -> ToolDef {
    ToolDef {
        title: "Stop using the Mac app",
        description: "Give back the app this chat was allowed to use. Call it as soon as you are \
            done, so another chat can use Computer Use.",
        input_schema: object_schema(json!({}), &[]),
        read_only: false,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct NoInput {}

impl Validate for NoInput {
    fn validate(&self) -> Result<(), ToolError> {
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct RequestInput {
    app: String,
    mode: Option<ComputerMode>,
}

impl Validate for RequestInput {
    fn validate(&self) -> Result<(), ToolError> {
        target(&self.app).map(|_| ())
    }
}

pub(super) fn target(app: &str) -> Result<AppTarget, ToolError> {
    let is_path = app.starts_with('/')
        && app.len() <= MAX_PATH
        && app.trim_end_matches('/').ends_with(".app")
        && !app.chars().any(char::is_control)
        && !app.split('/').any(|part| part == "..");
    if is_path {
        return Ok(AppTarget::Path(app.to_owned()));
    }
    let is_bundle_id = app.contains('.')
        && app.len() <= MAX_BUNDLE_ID
        && app.split('.').all(|part| {
            !part.is_empty() && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        });
    if is_bundle_id {
        return Ok(AppTarget::BundleId(app.to_owned()));
    }
    Err(ToolError::invalid(
        "app must be a bundle ID or the absolute path of an .app",
    ))
}

pub(super) fn reply(state: &ComputerState) -> Result<Value, ToolError> {
    serde_json::to_value(state).map_err(ToolError::internal)
}

pub(super) async fn run_status(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let NoInput {} = parse_args(args)?;
    let ComputerAccess { computer, .. } = svc.computer_access(ctx).await?;
    reply(&computer.check(&ctx.caller.chat_id).await)
}

pub(super) async fn run_request(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: RequestInput = parse_args(args)?;
    let ComputerAccess { computer, .. } = svc.computer_access(ctx).await?;
    let caller = svc.active_caller(ctx).await?;
    let mode = input.mode.unwrap_or(ComputerMode::SeeOnly);
    check_mode(&caller, mode)?;
    let provider = svc.own_provider(&caller).await;
    let request = app_request(ctx, caller, (provider, None), target(&input.app)?, mode);
    reply(&ask(ctx, computer, request).await?)
}

pub(super) fn app_request(
    ctx: &CallCtx,
    caller: ChatView,
    (provider, reports_to): (Provider, Option<Provider>),
    app: AppTarget,
    mode: ComputerMode,
) -> AppRequest {
    AppRequest {
        chat_id: caller.id,
        chat_title: caller.title.unwrap_or_else(|| "Untitled session".into()),
        provider,
        reports_to,
        app,
        mode,
        process: ctx.caller.cancel.clone(),
    }
}

pub(super) async fn ask(
    ctx: &CallCtx,
    computer: &Arc<ComputerUse>,
    request: AppRequest,
) -> Result<ComputerState, ToolError> {
    let wait = Duration::from_millis(MAX_SINGLE_WAIT_MS);
    tokio::select! {
        biased;
        answer = computer.request_app(request, wait, &ctx.cancel) => Ok(answer?),
        // The question stays open, and the next call hears the answer.
        () = ctx.abandoned.cancelled() => Err(CallCtx::wait_cancelled()),
    }
}

pub(super) async fn run_release(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let NoInput {} = parse_args(args)?;
    let ComputerAccess { computer, .. } = svc.computer_access(ctx).await?;
    computer.release(&ctx.caller.chat_id);
    Ok(json!({ "released": true }))
}

#[cfg(test)]
#[path = "computer_tests.rs"]
mod tests;
