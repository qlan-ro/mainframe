use std::time::Duration;

use mainframe_adapter_claude::adapter::ClaudeAdapter;
use mainframe_automations::ports::{
    AgentOutcome, AgentPort, AgentRequest, AgentStartError, WorktreeRequest,
};
use mainframe_types::chat_patch::ChatPatch;

use super::*;
use crate::AppCtx;

async fn with_project() -> (Arc<AppCtx>, String) {
    let ctx = AppCtx::test_ctx();
    let registry = &ctx.core.adapter_registry;
    registry.register(Arc::new(ClaudeAdapter::default()));
    let project = ctx.core.db.call(|db| db.projects.create("/project", None));
    let project = project.await.unwrap().id;
    (ctx, project)
}

fn chats(ctx: &AppCtx) -> ChatManagerPort {
    let registry = ctx.core.adapter_registry.clone();
    ChatManagerPort::new(ctx.chat.chat_manager.clone(), registry)
}

async fn count(ctx: &AppCtx, project: String) -> usize {
    let listed = ctx.core.db.call(move |db| db.chats.list(&project));
    listed.await.unwrap().len()
}

fn agent_port(ctx: &AppCtx) -> DaemonAgentPort {
    let events = broadcast::channel(16).0;
    let db = ctx.core.db.clone();
    DaemonAgentPort::new(Arc::new(chats(ctx)), events, db, GitFactory)
}

fn request(project: &str) -> AgentRequest {
    AgentRequest {
        prompt: "do the thing".into(),
        adapter_id: "claude".into(),
        model: None,
        permission_mode: None,
        project_id: Some(project.into()),
        run_id: "run-1".into(),
        worktree: None,
        auto_approve: None,
        timeout_minutes: None,
        expects: Vec::new(),
    }
}

#[tokio::test]
async fn a_step_that_gets_no_worktree_leaves_no_empty_chat_behind() {
    let (ctx, project) = with_project().await;
    let worktree = WorktreeRequest {
        base_branch: Some("main".into()),
        branch_name: "auto/review".into(),
    };
    let request = AgentRequest {
        worktree: Some(worktree),
        ..request(&project)
    };

    let failed = agent_port(&ctx).start(request).await.unwrap_err();

    assert!(matches!(failed, AgentStartError::Failed(_)), "{failed:?}");
    assert_eq!(count(&ctx, project).await, 0);
}

#[tokio::test]
async fn a_step_refused_by_a_restart_leaves_no_empty_chat_behind() {
    let (ctx, project) = with_project().await;
    ctx.chat.chat_manager.hold_work(Duration::from_secs(30));

    let refused = agent_port(&ctx).start(request(&project)).await.unwrap_err();

    assert!(matches!(refused, AgentStartError::Held));
    assert_eq!(count(&ctx, project).await, 0);
}

#[tokio::test]
async fn a_step_whose_chat_ended_without_a_last_report_is_interrupted() {
    let (ctx, _) = with_project().await;
    let events = broadcast::channel(16).0;
    let db = ctx.core.db.clone();
    let port = DaemonAgentPort::new(Arc::new(chats(&ctx)), events.clone(), db, GitFactory);
    port.expect_turn("c");
    let ended = |id: &str| DaemonEvent::ChatEnded { chat_id: id.into() };
    for id in ["other", "c"] {
        events.send(ended(id)).unwrap();
    }

    let watched = tokio::time::timeout(Duration::from_secs(5), port.watch("c")).await;

    assert_eq!(watched.unwrap().unwrap(), AgentOutcome::Interrupted);
}

#[tokio::test]
async fn a_chat_that_was_used_after_all_is_kept() {
    let (ctx, project) = with_project().await;
    let created = chats(&ctx)
        .create_chat(&project, "claude", None, None, None, "run-1")
        .await;
    let id = created.unwrap();
    let used = id.clone();
    let patch = ChatPatch {
        vendor_session_id: Some("native".into()),
        ..Default::default()
    };
    let update = ctx.core.db.call(move |db| db.chats.update(&used, &patch));
    update.await.unwrap();

    chats(&ctx).discard_unsent(&id).await;

    assert_eq!(count(&ctx, project).await, 1);
}
