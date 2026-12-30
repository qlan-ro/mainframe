//! `chat_launch`: create an ordinary top-level chat, optionally with a first
//! prompt. The chat records the caller as `created_by_chat_id` but has no
//! lineage: it is not a fork and not a task. It reports back once its work is
//! over (`reports.rs`).

use std::sync::Arc;

use mainframe_types::settings::ExecutionMode;
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use super::effort::{check_length, effort_schema, resolve_effort};
use super::launch_common::{
    launch, resolve_adapter, resolve_privileges, resolve_project, resolve_workspace,
};
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{
    Validate, WorkspaceInput, WorkspaceMode, check_opt_id, check_opt_len, check_text, id_schema,
    object_schema, parse_args, permission_mode_schema, string_schema, text_schema,
    workspace_schema,
};
use crate::outbox::OutboxKind;
use crate::policy::TITLE_MAX;
use crate::ports::{ChatView, LaunchRequest};
use crate::reports::reports_to;
use crate::service::OrchestrationService;
use crate::state::{AgentMessageKind, wrap_agent_message};

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Launch a Mainframe chat",
        description: "Start a separate top-level chat the user can open, optionally with a first \
            prompt. Use it when the user or your own instructions ask for a separate session. When \
            its work is over, or it needs the user, one message arrives in this chat: end your turn \
            instead of waiting for it. Set effort to what the work needs. Defaults: the caller's \
            project, adapter, model, permission mode, and plan mode; workspace project_root. Overrides \
            may only narrow privileges. The result's effort is null until the provider \
            has confirmed one. There is no retry key: if a launch result is lost, call chat_list \
            before launching again. promptDelivery queued means the prompt goes out once the new \
            worktree is set up. reportBack in the result says whether a report comes.",
        input_schema: object_schema(
            json!({
                "projectId": id_schema("Project id, or \"no-project\". Default: the caller's."),
                "prompt": text_schema("Optional first message."),
                "title": string_schema(TITLE_MAX, "Chat title."),
                "adapterId": id_schema("Adapter id from capabilities."),
                "model": string_schema(200, "Model id from capabilities."),
                "effort": effort_schema(),
                "permissionMode": permission_mode_schema(),
                "planMode": { "type": "boolean" },
                "workspace": workspace_schema(
                    &["inherit", "project_root", "new_worktree", "existing_worktree"],
                    "Where the chat runs. inherit is allowed only within the caller's project."
                ),
                "reportBack": {
                    "type": "boolean",
                    "description": "Default true. false: start it and hear nothing back."
                }
            }),
            &[],
        ),
        read_only: false,
        destructive: false,
        idempotent: false,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    project_id: Option<String>,
    prompt: Option<String>,
    title: Option<String>,
    adapter_id: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    permission_mode: Option<ExecutionMode>,
    plan_mode: Option<bool>,
    workspace: Option<WorkspaceInput>,
    report_back: Option<bool>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_opt_id("projectId", self.project_id.as_deref())?;
        if let Some(prompt) = &self.prompt {
            check_text("prompt", prompt)?;
        }
        check_opt_len("title", self.title.as_deref(), TITLE_MAX)?;
        check_opt_id("adapterId", self.adapter_id.as_deref())?;
        check_opt_len("model", self.model.as_deref(), 200)?;
        check_length(self.effort.as_deref())?;
        self.workspace.as_ref().map_or(Ok(()), Validate::validate)
    }
}

pub(super) async fn run(
    svc: &Arc<OrchestrationService>,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    let request = build_request(svc, &input, &caller).await?;
    let (chat, new_worktree) = launch(svc, ctx, &caller, request).await?;
    let delivery = match deliver_prompt(svc, &caller.id, &chat.id, input.prompt.as_deref()).await {
        Ok(delivery) => delivery,
        Err(err) => {
            svc.port.retire_chat(&chat.id, new_worktree).await;
            return Err(err);
        }
    };
    let report_back = input.report_back.unwrap_or(true)
        && delivery != "none"
        && reports_to(&chat, &caller)
        && svc.expect_report(&caller, &chat).await;
    let chat = svc.reread(chat).await;
    Ok(json!({
        "chatId": chat.id,
        "projectId": chat.project_id,
        "adapterId": chat.adapter_id,
        "model": chat.model,
        "effort": chat.effort.flatten(),
        "permissionMode": chat.permission_mode,
        "planMode": chat.plan_mode,
        "worktreePath": chat.worktree_path,
        "branchName": chat.branch_name,
        "state": svc.state_of(&chat),
        "promptDelivery": delivery,
        "reportBack": report_back,
    }))
}

/// Resolves every default and checks every ceiling before anything is created.
async fn build_request(
    svc: &OrchestrationService,
    input: &Input,
    caller: &ChatView,
) -> Result<LaunchRequest, ToolError> {
    let project_id = resolve_project(svc, input.project_id.as_deref(), caller).await?;
    let mut target = resolve_adapter(
        svc,
        input.adapter_id.as_deref(),
        input.model.as_deref(),
        caller,
    )
    .await?;
    let privileges = resolve_privileges(
        &target.adapter.id,
        target.adapter.auto_mode,
        input.permission_mode,
        input.plan_mode,
        caller,
    )?;
    let workspace = resolve_workspace(
        input.workspace.as_ref(),
        WorkspaceMode::ProjectRoot,
        caller,
        &project_id,
    )?;
    let effort = resolve_effort(
        svc,
        input.effort.as_deref(),
        &mut target,
        &project_id,
        &workspace,
    )
    .await?;
    Ok(LaunchRequest {
        project_id,
        adapter_id: target.adapter.id,
        model: target.model,
        effort,
        fast: None,
        permission_mode: privileges.mode,
        plan_mode: privileges.plan,
        title: input.title.clone(),
        workspace,
        created_by_chat_id: caller.id.clone(),
        parent_chat_id: None,
    })
}

async fn deliver_prompt(
    svc: &Arc<OrchestrationService>,
    caller_id: &str,
    chat_id: &str,
    prompt: Option<&str>,
) -> Result<&'static str, ToolError> {
    let Some(prompt) = prompt else {
        return Ok("none");
    };
    let body = wrap_agent_message(caller_id, AgentMessageKind::Launch, prompt);
    if svc.port.awaits_setup(chat_id).is_some() {
        svc.outbox
            .push(chat_id, caller_id, OutboxKind::Send, body, prompt);
        svc.flush_after_setup(chat_id);
        return Ok("queued");
    }
    svc.port.send(chat_id, &body).await?;
    Ok("started")
}

#[cfg(test)]
#[path = "chat_launch_tests.rs"]
mod tests;
