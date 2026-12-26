use std::time::Duration;

use mainframe_adapter_claude::adapter::ClaudeAdapter;
use mainframe_automations::ports::{AgentPort, AgentRequest, AgentStartError};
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

#[tokio::test]
async fn a_step_refused_by_a_restart_leaves_no_empty_chat_behind() {
    let (ctx, project) = with_project().await;
    let events = broadcast::channel(16).0;
    let port = DaemonAgentPort::new(
        Arc::new(chats(&ctx)),
        events,
        ctx.core.db.clone(),
        GitFactory,
    );
    ctx.chat.chat_manager.hold_work(Duration::from_secs(30));

    let request = AgentRequest {
        prompt: "do the thing".into(),
        adapter_id: "claude".into(),
        model: None,
        permission_mode: None,
        project_id: Some(project.clone()),
        run_id: "run-1".into(),
        worktree: None,
        auto_approve: None,
        timeout_minutes: None,
        expects: Vec::new(),
        attachments: Vec::new(),
    };
    let refused = port.start(request).await.unwrap_err();

    assert!(matches!(refused, AgentStartError::Held));
    assert_eq!(count(&ctx, project).await, 0);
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
