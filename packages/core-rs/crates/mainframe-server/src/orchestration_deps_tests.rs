//! The daemon port over a real `ChatManager` (stub adapter, in-memory DB).

use std::sync::Arc;

use mainframe_adapter_api::AdapterError;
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
        effort: None,
        fast: None,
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
        effort: None,
    }
}

fn code(err: PortError) -> Option<ErrorCode> {
    match err {
        PortError::Public(err) => Some(err.code),
        PortError::Internal(_) => None,
    }
}

#[test]
fn only_a_text_written_for_people_tells_why_a_prompt_was_not_sent() {
    let not_sent = |error: AdapterError| super::chat_port::not_sent(error.into());
    let ours = not_sent(AdapterError::Unavailable("Do this first."));
    assert!(matches!(ours, PortError::Public(err) if err.message == "Do this first."));
    let raw = not_sent(AdapterError::Message("KEY=secret".into()));
    assert!(matches!(raw, PortError::Internal(_)));
}

/// A chat `title` delegated by `parent`, with its running task row.
async fn delegate(
    ctx: &AppCtx,
    port: &DaemonOrchestrationPort,
    project_id: &str,
    parent: &str,
    (task_id, title): (&str, &str),
) -> String {
    let mut launch = request(project_id, parent, LaunchWorkspace::ProjectRoot);
    launch.parent_chat_id = Some(parent.into());
    launch.title = Some(title.into());
    let child = port.launch_chat(launch).await.unwrap().id;
    let task = running_task(task_id, parent, &child);
    super::DbTaskStore::new(ctx.core.db.clone())
        .insert(task)
        .await
        .unwrap();
    child
}

#[tokio::test]
async fn a_launched_chat_keeps_its_provenance_and_holds_a_credential_only_while_started() {
    let (ctx, port, project_id, caller) = setup().await;
    let mut launch = request(&project_id, &caller, LaunchWorkspace::ProjectRoot);
    launch.fast = Some(false);
    let chat = port.launch_chat(launch).await.unwrap();
    // Said, not left to the provider's default.
    let stored = ctx.chat.chat_manager.get_chat(&chat.id).unwrap();
    assert_eq!(stored.tuning.fast, Some(Some(false)));
    assert_eq!(chat.created_by_chat_id.as_deref(), Some(caller.as_str()));
    assert_eq!(chat.permission_mode, ExecutionMode::AcceptEdits);
    assert!(chat.plan_mode);
    assert_eq!(chat.title.as_deref(), Some("Review"));
    assert_eq!(chat.parent_chat_id, None);
    let listed = port.list_chats(&project_id, false).await.unwrap();
    let found = listed.iter().find(|c| c.id == chat.id).unwrap();
    assert_eq!(found.created_by_chat_id.as_deref(), Some(caller.as_str()));

    let (chats, service) = (&ctx.chat.chat_manager, &ctx.chat.orchestration);
    let has_credential = || service.credentials().has_credential(&chat.id);
    assert!(!has_credential());
    chats.start_chat(&chat.id).await;
    assert!(has_credential());
    chats.end_chat(&chat.id).await;
    assert!(!has_credential());
}

#[tokio::test]
async fn invalid_workspaces_are_refused_before_anything_is_created() {
    let (_ctx, port, project_id, caller) = setup().await;
    let before = port.list_chats(&project_id, true).await.unwrap().len();
    let branch = |base: &str, name: &str| LaunchWorkspace::NewWorktree {
        base_branch: base.into(),
        branch_name: name.into(),
        folders: None,
    };
    let foreign = LaunchWorkspace::ExistingWorktree {
        worktree_path: std::env::temp_dir().to_string_lossy().into_owned(),
        folders: None,
    };
    let invalid = Some(ErrorCode::WorkspaceInvalid);
    // The project is not a repository, so a valid name fails later, inside git.
    for (project, workspace, expected) in [
        (project_id.as_str(), branch("main", "-oops"), invalid),
        (&project_id, branch("main", "a..b"), invalid),
        (&project_id, branch("main", "a b"), invalid),
        (&project_id, branch("main", "fix/#123"), invalid),
        (&project_id, branch("-oops", "x"), invalid),
        (&project_id, branch("", "x"), invalid),
        (&project_id, branch("main", "feat/mcp-server"), None),
        (&project_id, foreign, None),
        (NO_PROJECT_ID, branch("main", "x"), invalid),
    ] {
        let case = format!("{workspace:?} in {project}");
        let launch = port.launch_chat(request(project, &caller, workspace));
        assert_eq!(code(launch.await.unwrap_err()), expected, "{case}");
    }
    assert_eq!(
        port.list_chats(&project_id, true).await.unwrap().len(),
        before
    );
}

#[tokio::test]
async fn a_delegated_child_reports_its_task_and_boot_interrupts_open_tasks() {
    let (ctx, port, project_id, caller) = setup().await;
    let child = delegate(&ctx, &port, &project_id, &caller, ("task_1", "Review")).await;
    // What the service's `save` does after every task write.
    port.chat_changed(&caller);
    port.chat_changed(&child);

    let chats = &ctx.chat.chat_manager;
    let reported = chats.get_chat(&child).unwrap().orchestration;
    let delegation = reported.delegation.unwrap();
    assert_eq!(delegation.task_id, "task_1");
    assert_eq!(delegation.status, TaskStatus::Running);
    assert_eq!(reported.created_by_chat_id.as_ref(), Some(&caller));
    let parent_chat = chats.get_chat(&caller).unwrap();
    assert_eq!(parent_chat.orchestration.delegated_waiting, Some(false));
    assert_eq!(parent_chat.display_status, Some(DisplayStatus::Working));
    assert_eq!(parent_chat.is_running, Some(false));

    let view = port.chat(&child).await.unwrap().unwrap();
    assert_eq!(view.task_id.as_deref(), Some("task_1"));
    assert_eq!(view.parent_chat_id.as_ref(), Some(&caller));
    let listed = port.list_chats(&project_id, false).await.unwrap();
    let row = listed.iter().find(|c| c.id == child).unwrap();
    assert_eq!(row.task_id.as_deref(), Some("task_1"));

    ctx.chat.orchestration.clone().reconcile_boot().await;
    let store = super::DbTaskStore::new(ctx.core.db.clone());
    let after = store.get("task_1").await.unwrap().unwrap();
    assert_eq!(after.status, TaskStatus::Interrupted);
    assert_eq!(after.delivery, TaskDelivery::Dropped);
    assert_eq!(
        chats.get_chat(&caller).unwrap().display_status,
        Some(DisplayStatus::Idle)
    );
}

/// The Stop cascade runs through the real `ChatManager::interrupt_chat` hook,
/// two levels deep so it has to recurse.
#[tokio::test]
async fn a_task_tree_asks_for_permission_at_its_top_chat_and_stops_with_it() {
    use super::push::{DelegatedPush, delegated_permission_push};

    let (ctx, port, project_id, caller) = setup().await;
    let child = delegate(&ctx, &port, &project_id, &caller, ("task_1", "Review")).await;
    let grandchild = delegate(&ctx, &port, &project_id, &child, ("task_2", "Race check")).await;

    // A grandchild's card sits inside its parent's card, so its push still
    // opens the chat the sidebar lists.
    for (chat, body) in [
        (
            &child,
            r#""Review" (sub-agent of "Untitled session") needs permission"#,
        ),
        (
            &grandchild,
            r#""Race check" (sub-agent of "Review") needs permission"#,
        ),
    ] {
        let expected = DelegatedPush {
            body: body.into(),
            open_chat_id: caller.clone(),
        };
        let push = delegated_permission_push(&ctx.core.db, chat, "needs permission").await;
        assert_eq!(push, Some(expected));
    }
    let own = delegated_permission_push(&ctx.core.db, &caller, "needs permission").await;
    assert_eq!(own, None);

    ctx.chat.chat_manager.interrupt_chat(&caller).await.unwrap();
    let store = super::DbTaskStore::new(ctx.core.db.clone());
    for (task_id, chat) in [("task_1", &child), ("task_2", &grandchild)] {
        let task = store.get(task_id).await.unwrap().unwrap();
        assert_eq!(task.status, TaskStatus::Cancelled, "{task_id}");
        assert_eq!(task.delivery, TaskDelivery::Dropped, "{task_id}");
        // The stopped chat stays open and readable.
        assert!(ctx.chat.chat_manager.get_chat(chat).is_some(), "{task_id}");
    }
}

#[path = "orchestration_deps_automation_tests.rs"]
mod automation;
#[path = "orchestration_deps_restart_tests.rs"]
mod restart;

#[path = "orchestration_deps_worktree_tests.rs"]
mod worktree;

#[tokio::test]
async fn a_chat_that_opened_on_another_worker_leaves_the_list_but_can_still_be_read() {
    use mainframe_db::session_moves::{SourceMove, arrive, commit};
    let (ctx, port, project_id, moved) = setup().await;
    let listed = async || {
        let chats = port.list_chats(&project_id, true).await.unwrap();
        chats.iter().any(|chat| chat.id == moved)
    };
    let id = moved.clone();
    let record = SourceMove {
        move_id: "move_1".into(),
        worker_id: "worker:studio".into(),
        project_id: "there".into(),
        fingerprint: "print".into(),
        left_out: Vec::new(),
    };
    let store = move |db: &mainframe_db::DatabaseManager| commit(db.connection(), &id, &record);
    ctx.core.db.call(store).await.unwrap();
    assert!(listed().await, "the move is not finished yet");
    let id = moved.clone();
    let store = move |db: &mainframe_db::DatabaseManager| {
        arrive(db.connection(), &id, ("move_1", "print"), "chat_there")
    };
    assert!(ctx.core.db.call(store).await.unwrap());
    assert!(!listed().await);
    assert_eq!(port.chat(&moved).await.unwrap().unwrap().id, moved);
}
