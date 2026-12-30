//! Creating a delegated task: every check, the child chat, the task row, and
//! the prompt.

use std::sync::Arc;

use mainframe_types::BoxFuture;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};

use super::Input;
use crate::calls::CallCtx;
use crate::errors::{ToolError, cap_chars};
use crate::input::WorkspaceMode;
use crate::ports::{ChatView, LaunchRequest};
use crate::service::OrchestrationService;
use crate::state::{AgentMessageKind, wrap_agent_message};
use crate::tasks::now;
use crate::tools::effort::resolve_effort;
use crate::tools::launch_common::{launch, resolve_adapter, resolve_privileges, resolve_workspace};

pub(super) enum Created {
    New(DelegatedTask),
    /// A concurrent call with the same `clientRequestId` got there first.
    Existing(DelegatedTask),
}

/// Checks and creates under the tree's lock: the idempotency check, the limit
/// checks, and the insert must run as one step, or two concurrent calls can
/// both pass every check before either has inserted. The lock is released
/// before a `wait` call blocks, so it never holds up a sibling delegation.
pub(super) async fn create(
    svc: &Arc<OrchestrationService>,
    ctx: &CallCtx,
    input: &Input,
    caller: &ChatView,
) -> Result<Created, ToolError> {
    let _guard = svc.tree_locks.acquire(&svc.tree_key(caller).await?).await;
    // A Stop's sweep while this call waited for the lock cannot see the task inserted below.
    svc.active_caller(ctx).await?;
    if let Some(existing) = find_existing(svc, input, caller).await? {
        return Ok(Created::Existing(existing));
    }
    if input.goal.is_some() {
        svc.refuse_second_goal(caller).await?;
    }
    let request = build_request(svc, input, caller).await?;
    svc.check_task_limits(&caller.id).await?;
    let (child, new_worktree) = launch(svc, ctx, caller, request).await?;
    let task = match record(svc, input, caller, &child).await {
        Ok(task) => task,
        Err(err) => {
            // Without its row the child is unreachable for the caller.
            svc.port.retire_chat(&child.id, new_worktree).await;
            return Err(err);
        }
    };
    // A Stop during record can finish its sweep before the task is visible.
    check_caller(svc, ctx, &task).await?;
    lend(svc, input, &task).await?;
    let prompt = task_prompt(caller, &input.task);
    if let Some(setup) = svc.port.awaits_setup(&child.id) {
        tokio::spawn(start_after(setup, Arc::clone(svc), task.clone(), prompt));
        return Ok(Created::New(task));
    }
    let sent = svc.port.send(&child.id, &prompt).await;
    let settled = svc.settle_start(&task, sent).await;
    let active = check_caller(svc, ctx, &task).await;
    let task = settled?;
    active?;
    Ok(Created::New(task))
}

/// Starts a task whose worktree is still being set up. That can take minutes,
/// which neither the call nor the tree's lock can wait for.
async fn start_after(
    setup: BoxFuture<'static, ()>,
    svc: Arc<OrchestrationService>,
    task: DelegatedTask,
    prompt: String,
) {
    setup.await;
    let started = async {
        if svc.find_task(&task.id).await?.status.is_terminal() {
            return Ok(());
        }
        let sent = svc.port.send(&task.child_chat_id, &prompt).await;
        svc.settle_start(&task, sent).await.map(|_| ())
    };
    let started: Result<(), ToolError> = started.await;
    if let Err(err) = started {
        tracing::warn!(chat_id = task.child_chat_id, task_id = task.id, error = %err, "a delegated task did not start after its setup");
    }
}

/// Before the prompt, so the child has the approval from its first call on.
async fn lend(
    svc: &OrchestrationService,
    input: &Input,
    task: &DelegatedTask,
) -> Result<(), ToolError> {
    let (Some(goal), Some(computer)) = (&input.goal, svc.computer()) else {
        return Ok(());
    };
    let lent = computer.lend(&goal.lends, &task.child_chat_id);
    if let Err(err) = lent {
        let reason = "the approval for the app ended while this task was starting";
        svc.cancel_task(task.clone(), Some(reason.to_string()))
            .await;
        return Err(err.into());
    }
    Ok(())
}

async fn check_caller(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    task: &DelegatedTask,
) -> Result<(), ToolError> {
    if let Err(err) = svc.active_caller(ctx).await {
        let reason = "the caller was stopped while this task was starting";
        svc.cancel_task(task.clone(), Some(reason.to_string()))
            .await;
        return Err(err);
    }
    Ok(())
}

pub(super) async fn find_existing(
    svc: &OrchestrationService,
    input: &Input,
    caller: &ChatView,
) -> Result<Option<DelegatedTask>, ToolError> {
    let Some(key) = &input.client_request_id else {
        return Ok(None);
    };
    Ok(svc.tasks.by_request(&caller.id, key).await?)
}

async fn build_request(
    svc: &OrchestrationService,
    input: &Input,
    caller: &ChatView,
) -> Result<LaunchRequest, ToolError> {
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
        WorkspaceMode::Inherit,
        caller,
        &caller.project_id,
    )?;
    let effort = resolve_effort(
        svc,
        input.effort.as_deref(),
        &mut target,
        &caller.project_id,
        &workspace,
    )
    .await?;
    let title = input
        .title
        .clone()
        .unwrap_or_else(|| titled("Task", &input.task));
    Ok(LaunchRequest {
        project_id: caller.project_id.clone(),
        adapter_id: target.adapter.id,
        model: target.model,
        effort,
        fast: input.goal.as_ref().and_then(|goal| goal.fast),
        permission_mode: privileges.mode,
        plan_mode: privileges.plan,
        title: Some(title),
        workspace,
        created_by_chat_id: caller.id.clone(),
        parent_chat_id: Some(caller.id.clone()),
    })
}

pub(super) fn titled(kind: &str, task: &str) -> String {
    let first = task
        .lines()
        .find(|l| !l.trim().is_empty())
        .unwrap_or(task)
        .trim();
    format!("{kind}: {}", cap_chars(first, 60))
}

async fn record(
    svc: &OrchestrationService,
    input: &Input,
    caller: &ChatView,
    child: &ChatView,
) -> Result<DelegatedTask, ToolError> {
    let parent_depth = svc.tasks.by_child(&caller.id).await?.map_or(0, |t| t.depth);
    let at = now();
    let task = DelegatedTask {
        id: format!("task_{}", child.id),
        parent_chat_id: caller.id.clone(),
        child_chat_id: child.id.clone(),
        client_request_id: input.client_request_id.clone(),
        title: child.title.clone(),
        role: input.role.unwrap_or(TaskRole::General),
        status: TaskStatus::Queued,
        depth: parent_depth + 1,
        effort: None,
        summary: None,
        error: None,
        cancel_reason: None,
        delivery: TaskDelivery::Pending,
        created_at: at.clone(),
        updated_at: at,
        completed_at: None,
    };
    svc.tasks.insert(task.clone()).await?;
    Ok(task)
}

/// The child's only message: who delegated it and the task itself.
fn task_prompt(caller: &ChatView, task: &str) -> String {
    let preface = format!(
        "This is a task delegated by chat {} (\"{}\"). Your final reply is returned to it as the \
         task result.",
        caller.id,
        caller.title.as_deref().unwrap_or("untitled")
    );
    wrap_agent_message(
        &caller.id,
        AgentMessageKind::Task,
        &format!("{preface}\n\n{task}"),
    )
}
