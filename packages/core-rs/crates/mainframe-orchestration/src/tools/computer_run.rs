//! `computer_run`: gives one goal in one Mac app to the model the person
//! chose. The approval is asked for and held by the calling chat.

use std::sync::Arc;
use std::time::Duration;

use mainframe_computer::ComputerError;
use mainframe_types::computer::{ComputerMode, ComputerState};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::time::Instant;

use super::ToolDef;
use super::computer::{app_request, app_schema, ask, reply, target};
use super::delegate_task::start_goal;
use crate::calls::CallCtx;
use crate::computer_access::{ComputerAccess, check_mode, unavailable};
use crate::errors::ToolError;
use crate::input::{Validate, check_text, object_schema, parse_args, text_schema};
use crate::policy::{MAX_SINGLE_WAIT_MS, check_sandbox};
use crate::service::OrchestrationService;

/// Its child would be an ordinary chat, which stays with all it saw.
const TEMPORARY: &str = "A temporary chat gives no goals away. Ask for the app with \
    computer_request_app and use it yourself.";

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Do something in a Mac app",
        description: "Give a goal in one Mac app to the model the user chose for Computer Use. It \
            looks and acts in the app by itself and reports back. Use it, for example, to test the \
            app this project builds. The user first allows the app in a macOS panel, once for \
            all goals in it, unless they always allow it. Waits under a minute. On \
            waitingForApproval call again with the same arguments, or end your turn. On \
            waitReturned timeout end your turn: the result arrives here as a message. One goal \
            at a time. Call computer_release when you are done with the app. If the user says no, \
            don't ask again. Never possible: Mainframe, terminals, code editors, password \
            managers, System Settings and macOS's own dialogs.",
        input_schema: object_schema(
            json!({
                "app": app_schema(),
                "goal": text_schema(
                    "What to do, with every value to enter, and what to check and report. The \
                     other model sees nothing else of this chat. Never include passwords or \
                     other secrets."
                ),
                "mode": {
                    "enum": ["seeOnly", "seeAndControl"],
                    "description": "Default seeOnly, which can only look. Plan mode allows only \
                        seeOnly."
                }
            }),
            &["app", "goal"],
        ),
        read_only: false,
        destructive: true,
        idempotent: false,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    app: String,
    goal: String,
    mode: Option<ComputerMode>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_text("goal", &self.goal)?;
        target(&self.app).map(|_| ())
    }
}

pub(super) async fn run(
    svc: &Arc<OrchestrationService>,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let ComputerAccess { computer, .. } = svc.computer_access(ctx).await?;
    let caller = svc.active_caller(ctx).await?;
    let mode = input.mode.unwrap_or(ComputerMode::SeeOnly);
    check_mode(&caller, mode)?;
    if caller.temporary {
        return Err(unavailable(TEMPORARY));
    }
    // Before the question, which would end the approval that goal works with.
    svc.refuse_second_goal(&caller).await?;
    let _slot = ctx.caller.begin_wait()?;
    let deadline = Instant::now() + Duration::from_millis(MAX_SINGLE_WAIT_MS);
    let driver = svc.driver_for(&caller).await;
    let chosen = driver.chosen.as_ref();
    let adapter = chosen.map_or(&caller.adapter_id, |chosen| &chosen.adapter_id);
    // Before the question, which would ask for an app that nothing may use.
    check_sandbox(&caller.privileges(), adapter)?;
    let receivers = (driver.provider.clone(), driver.reports_to.clone());
    let request = app_request(svc, ctx, receivers, target(&input.app)?, mode);
    // An approval to control from before a plan serves nothing during it.
    if caller.plan_mode || !computer.covers(&request) {
        match ask(ctx, computer, request.clone()).await? {
            ComputerState::Active { mode: given, .. } if given < mode => {
                return Err(ComputerError::SeeOnly.into());
            }
            ComputerState::Active { .. } => {}
            other => return reply(&other),
        }
    }
    let task = start_goal(svc, ctx, &caller, driver, (brief(&input, mode), request)).await?;
    let left = deadline.saturating_duration_since(Instant::now());
    let (task, returned) = svc.wait_task(ctx, &task.id, left).await?;
    svc.task_result(&task, Some(returned)).await
}

fn brief(Input { app, goal, .. }: &Input, mode: ComputerMode) -> String {
    let may = match mode {
        ComputerMode::SeeOnly => "You can only look at it.",
        ComputerMode::SeeAndControl => "You can look and act.",
    };
    format!("{goal}\n\nApp: {app}. {may}")
}

#[cfg(test)]
#[path = "computer_run_tests.rs"]
mod tests;
