//! The daemon port over a real `ChatManager` (stub adapter, in-memory DB).

use std::sync::Arc;

use mainframe_orchestration::errors::{ErrorCode, PortError};
use mainframe_orchestration::ports::{
    LaunchRequest, LaunchWorkspace, OrchestrationPort, TaskStore,
};
use mainframe_types::chat::{DisplayStatus, NO_PROJECT_ID, NewChat};
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};
use mainframe_types::settings::ExecutionMode;

use super::DaemonOrchestrationPort;
use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;

async fn setup() -> (Arc<AppCtx>, DaemonOrchestrationPort, String, String) {
    let ctx = AppCtx::test_ctx();
    ctx.core
        .adapter_registry
        .register(StubAdapter::new("claude", false));
    let dir = std::env::temp_dir().join(format!("mf-orch-{}", nanoid::nanoid!()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.to_string_lossy().into_owned();
    let project = ctx
        .core
        .db
        .call(move |d| d.projects.create(&path, None))
        .await
        .unwrap();
    let chats = ctx.chat.chat_manager.clone();
    let caller = chats
        .create_chat(NewChat {
            project_id: project.id.clone(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    let port = DaemonOrchestrationPort::new(
        chats,
        ctx.core.db.clone(),
        Arc::clone(&ctx.core.adapter_registry),
        ctx.core.broadcast.clone(),
    );
    (ctx, port, project.id, caller.id)
}

fn request(project_id: &str, caller: &str, workspace: LaunchWorkspace) -> LaunchRequest {
    LaunchRequest {
        project_id: project_id.into(),
        adapter_id: "claude".into(),
        model: None,
        permission_mode: ExecutionMode::AcceptEdits,
        plan_mode: true,
        title: Some("Review".into()),
        workspace,
        created_by_chat_id: caller.into(),
        parent_chat_id: None,
    }
}

fn running_task(id: &str, parent: &str, child: &str) -> DelegatedTask {
    DelegatedTask {
        id: id.into(),
        parent_chat_id: parent.into(),
        child_chat_id: child.into(),
        client_request_id: None,
        title: None,
        role: TaskRole::General,
        status: TaskStatus::Running,
        depth: 1,
        summary: None,
        error: None,
        cancel_reason: None,
        delivery: TaskDelivery::Pending,
        created_at: "t".into(),
        updated_at: "t".into(),
        completed_at: None,
    }
}

fn code(err: PortError) -> Option<ErrorCode> {
    match err {
        PortError::Public(err) => Some(err.code),
        PortError::Internal(_) => None,
    }
}

#[tokio::test]
async fn launch_creates_a_chat_with_provenance_mode_plan_and_title() {
    let (_ctx, port, project_id, caller) = setup().await;
    let chat = port
        .launch_chat(request(&project_id, &caller, LaunchWorkspace::ProjectRoot))
        .await
        .unwrap();
    assert_eq!(chat.created_by_chat_id.as_deref(), Some(caller.as_str()));
    assert_eq!(chat.permission_mode, ExecutionMode::AcceptEdits);
    assert!(chat.plan_mode);
    assert_eq!(chat.title.as_deref(), Some("Review"));
    assert_eq!(chat.parent_chat_id, None);

    let listed = port.list_chats(&project_id, false).await.unwrap();
    let found = listed.iter().find(|c| c.id == chat.id).unwrap();
    assert_eq!(found.created_by_chat_id.as_deref(), Some(caller.as_str()));
}

#[tokio::test]
async fn invalid_workspaces_are_refused_before_anything_is_created() {
    let (_ctx, port, project_id, caller) = setup().await;
    let before = port.list_chats(&project_id, true).await.unwrap().len();
    let bad_branch = LaunchWorkspace::NewWorktree {
        base_branch: "main".into(),
        branch_name: "-oops".into(),
    };
    let err = port
        .launch_chat(request(&project_id, &caller, bad_branch))
        .await
        .unwrap_err();
    assert_eq!(code(err), Some(ErrorCode::WorkspaceInvalid));
    let foreign = LaunchWorkspace::ExistingWorktree {
        worktree_path: std::env::temp_dir().to_string_lossy().into_owned(),
    };
    let err = port
        .launch_chat(request(&project_id, &caller, foreign))
        .await
        .unwrap_err();
    assert_eq!(code(err), Some(ErrorCode::WorkspaceInvalid));
    let no_project = LaunchWorkspace::NewWorktree {
        base_branch: "main".into(),
        branch_name: "x".into(),
    };
    let err = port
        .launch_chat(request(NO_PROJECT_ID, &caller, no_project))
        .await
        .unwrap_err();
    assert_eq!(code(err), Some(ErrorCode::WorkspaceInvalid));
    assert_eq!(
        port.list_chats(&project_id, true).await.unwrap().len(),
        before
    );
}

#[tokio::test]
async fn a_spawn_through_the_chat_manager_issues_a_credential() {
    let (ctx, _port, _project_id, caller) = setup().await;
    let service = ctx.chat.orchestration.clone();
    let chats = ctx.chat.chat_manager.clone();
    assert!(!service.credentials().has_credential(&caller));
    chats.start_chat(&caller).await;
    assert!(service.credentials().has_credential(&caller));
    chats.end_chat(&caller).await;
    assert!(!service.credentials().has_credential(&caller));
}

#[tokio::test]
async fn a_delegated_child_reports_its_task_and_boot_interrupts_open_tasks() {
    let (ctx, port, project_id, caller) = setup().await;
    let mut launch = request(&project_id, &caller, LaunchWorkspace::ProjectRoot);
    launch.parent_chat_id = Some(caller.clone());
    let child = port.launch_chat(launch).await.unwrap();
    let store = super::DbTaskStore::new(ctx.core.db.clone());
    store
        .insert(running_task("task_1", &caller, &child.id))
        .await
        .unwrap();
    // What the service's `save` does after every task write.
    port.chat_changed(&caller);
    port.chat_changed(&child.id);

    let chats = ctx.chat.chat_manager.clone();
    let child_chat = chats.get_chat(&child.id).unwrap();
    let delegation = child_chat.orchestration.delegation.clone().unwrap();
    assert_eq!(delegation.task_id, "task_1");
    assert_eq!(delegation.status, TaskStatus::Running);
    assert_eq!(
        child_chat.orchestration.created_by_chat_id.as_deref(),
        Some(caller.as_str())
    );
    let parent_chat = chats.get_chat(&caller).unwrap();
    assert_eq!(parent_chat.orchestration.delegated_waiting, Some(false));
    assert_eq!(parent_chat.display_status, Some(DisplayStatus::Working));
    assert_eq!(parent_chat.is_running, Some(false));

    let view = port.chat(&child.id).await.unwrap().unwrap();
    assert_eq!(view.task_id.as_deref(), Some("task_1"));
    assert_eq!(view.parent_chat_id.as_deref(), Some(caller.as_str()));
    let listed = port.list_chats(&project_id, false).await.unwrap();
    let row = listed.iter().find(|c| c.id == child.id).unwrap();
    assert_eq!(row.task_id.as_deref(), Some("task_1"));

    ctx.chat.orchestration.clone().reconcile_boot().await;
    let after = store.get("task_1").await.unwrap().unwrap();
    assert_eq!(after.status, TaskStatus::Interrupted);
    assert_eq!(after.delivery, TaskDelivery::Dropped);
    assert_eq!(
        chats.get_chat(&caller).unwrap().display_status,
        Some(DisplayStatus::Idle)
    );
}

/// The Stop cascade through the *real* hook (`ChatManager::interrupt_chat`
/// calling `OrchestrationHooks::on_chat_stopping`), not `FakePort` driven
/// directly by a unit test. Depth two, so the cascade must actually recurse
/// through the real `ChatManager`/DB/event-broadcast wiring, not merely
/// iterate an in-memory fixture.
#[tokio::test]
async fn interrupting_a_chat_through_the_real_hook_cascades_through_its_whole_task_tree() {
    let (ctx, port, project_id, caller) = setup().await;
    let store = super::DbTaskStore::new(ctx.core.db.clone());
    let mut launch = request(&project_id, &caller, LaunchWorkspace::ProjectRoot);
    launch.parent_chat_id = Some(caller.clone());
    let child = port.launch_chat(launch).await.unwrap();
    let mut launch = request(&project_id, &child.id, LaunchWorkspace::ProjectRoot);
    launch.parent_chat_id = Some(child.id.clone());
    let grandchild = port.launch_chat(launch).await.unwrap();
    store
        .insert(running_task("task_1", &caller, &child.id))
        .await
        .unwrap();
    store
        .insert(running_task("task_2", &child.id, &grandchild.id))
        .await
        .unwrap();

    let chats = ctx.chat.chat_manager.clone();
    // The real path: `ChatManager::interrupt_chat` → `OrchestrationHooks::
    // on_chat_stopping` → `OrchestrationService::cascade_stop`, not a direct
    // call into the service and not `FakePort`.
    chats.interrupt_chat(&caller).await;

    let task_1 = store.get("task_1").await.unwrap().unwrap();
    let task_2 = store.get("task_2").await.unwrap().unwrap();
    assert_eq!(task_1.status, TaskStatus::Cancelled);
    assert_eq!(task_2.status, TaskStatus::Cancelled);
    assert_eq!(task_1.delivery, TaskDelivery::Dropped);
    assert_eq!(task_2.delivery, TaskDelivery::Dropped);
    // Both child chats are kept, open and readable, not archived or deleted.
    assert!(chats.get_chat(&child.id).is_some());
    assert!(chats.get_chat(&grandchild.id).is_some());
}

#[tokio::test]
async fn a_task_chats_permission_push_names_its_parent_and_opens_the_top_level_chat() {
    use super::push::{DelegatedPush, delegated_permission_push};

    let (ctx, port, project_id, caller) = setup().await;
    let store = super::DbTaskStore::new(ctx.core.db.clone());
    let mut launch = request(&project_id, &caller, LaunchWorkspace::ProjectRoot);
    launch.parent_chat_id = Some(caller.clone());
    let child = port.launch_chat(launch).await.unwrap();
    let mut launch = request(&project_id, &child.id, LaunchWorkspace::ProjectRoot);
    launch.parent_chat_id = Some(child.id.clone());
    launch.title = Some("Race check".into());
    let grandchild = port.launch_chat(launch).await.unwrap();
    for (id, parent, kid) in [
        ("task_1", caller.as_str(), child.id.as_str()),
        ("task_2", child.id.as_str(), grandchild.id.as_str()),
    ] {
        store.insert(running_task(id, parent, kid)).await.unwrap();
    }

    assert_eq!(
        delegated_permission_push(&ctx.core.db, &child.id).await,
        Some(DelegatedPush {
            body: "\"Review\" (task of \"Untitled session\") needs permission".into(),
            open_chat_id: caller.clone(),
        })
    );
    // A grandchild's card sits inside its parent's card, so the push still
    // opens the chat the sidebar lists.
    assert_eq!(
        delegated_permission_push(&ctx.core.db, &grandchild.id).await,
        Some(DelegatedPush {
            body: "\"Race check\" (task of \"Review\") needs permission".into(),
            open_chat_id: caller.clone(),
        })
    );
    assert_eq!(delegated_permission_push(&ctx.core.db, &caller).await, None);
}

#[path = "orchestration_deps_automation_tests.rs"]
mod automation;
