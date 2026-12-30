//! The delete-worktree route's sequence: review, tear down, review again, remove, notify.

use std::collections::BTreeSet;
use std::sync::Arc;

use axum::http::StatusCode;
use mainframe_background_tasks::kill::{KillTasksForChatArgs, SessionLike, kill_tasks_for_chat};
use mainframe_chat::WorktreeUser;
use mainframe_services::workspace::WorktreeRemoval;

use super::delete_guard::{self, Refusal};
use super::delete_target::registered_worktree;
use super::delete_text::{CHANGED, STILL_RUNNING, kept_because};
use crate::ctx::AppCtx;
use crate::respond::ApiError;

pub(super) struct WorktreeTarget<'a> {
    pub project_id: &'a str,
    pub project_path: &'a str,
    pub worktree_path: &'a str,
    pub acknowledged: Option<&'a str>,
}

/// Verifies the target, refuses unacknowledged losses, stops every chat's work
/// and session in it, checks the target and losses again, removes it, then
/// re-announces those chats.
pub(super) async fn validate_and_delete_worktree(
    ctx: &Arc<AppCtx>,
    target: WorktreeTarget<'_>,
    branch_name: Option<String>,
) -> Result<WorktreeRemoval, Refusal> {
    let WorktreeTarget {
        project_id,
        project_path,
        worktree_path,
        acknowledged,
    } = target;
    let branch_name = branch_name.as_deref();
    let found = registered_worktree(project_path, worktree_path, branch_name).await?;
    let first = delete_guard::review(ctx, project_path, &found).await?;
    let force = delete_guard::forced(&first, acknowledged)?;

    kill_worktree_tasks(ctx, &first.users).await;
    let cm = &ctx.chat.chat_manager;
    if !cm.stop_sessions_of(&first.users).await.is_empty() {
        return Err(ApiError::new(StatusCode::CONFLICT, STILL_RUNNING).into());
    }
    cm.stop_services_of(&first.users).await;
    let aliases = [worktree_path, found.listed_path.as_str()];
    let same_project = cm
        .stop_worktree_services_with_aliases(project_id, &found.real_path, &aliases)
        .await
        .map_err(|error| ApiError::internal("stopping worktree services", error))?;

    if registered_worktree(project_path, worktree_path, branch_name).await? != found {
        return Err(ApiError::new(StatusCode::CONFLICT, CHANGED).into());
    }
    let now = delete_guard::review(ctx, project_path, &found).await?;
    let now = delete_guard::unchanged(&first, now)?;
    if !cm.live_sessions_of(&now.users).is_empty() {
        return Err(ApiError::new(StatusCode::CONFLICT, STILL_RUNNING).into());
    }
    let linked = cm
        .keep_linked_files_of(&found.real_path)
        .await
        .map_err(|error| ApiError::Conflict(kept_because(error)))?;
    let removed = delete_guard::remove(project_path, &found, &now, linked, force).await;
    // expected: an unreadable path reads as present, so its chats stay bound
    let gone = !tokio::fs::try_exists(&found.real_path)
        .await
        .unwrap_or(true);
    if removed.is_ok() || gone {
        announce(ctx, &now.users, &same_project);
    }
    removed
}

fn announce(ctx: &AppCtx, users: &[WorktreeUser], same_project: &[String]) {
    let users = users.iter().map(|user| user.chat_id.as_str());
    let others = same_project.iter().map(String::as_str);
    for chat_id in users.chain(others).collect::<BTreeSet<_>>() {
        ctx.chat.chat_manager.emit_worktree_deleted(chat_id);
    }
}

async fn kill_worktree_tasks(ctx: &Arc<AppCtx>, users: &[WorktreeUser]) {
    for user in users {
        let session = ctx
            .chat
            .chat_manager
            .get_session_for_chat(&user.chat_id)
            .map(crate::session_kill_bridge::SessionKillBridge);
        let session_ref = session.as_ref().map(|s| s as &dyn SessionLike);
        kill_tasks_for_chat(KillTasksForChatArgs {
            chat_id: &user.chat_id,
            // The resolved directory is the spool prefix the chat's tasks live under.
            worktree_path: Some(&user.resolved_dir),
            session: session_ref,
            tracker: &ctx.core.background_tasks,
        })
        .await;
    }
}
