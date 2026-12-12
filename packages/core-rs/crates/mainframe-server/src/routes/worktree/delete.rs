//! The delete-worktree route's sequence: review, tear down, review again, remove, notify.

use std::collections::BTreeSet;
use std::sync::Arc;

use mainframe_background_tasks::kill::{KillTasksForChatArgs, SessionLike, kill_tasks_for_chat};
use mainframe_chat::WorktreeUser;

use super::delete_guard::{self, Refusal};
use crate::ctx::AppCtx;

pub(super) struct WorktreeTarget<'a> {
    pub project_id: &'a str,
    pub project_path: &'a str,
    pub worktree_path: &'a str,
    pub acknowledged: Option<&'a str>,
}

/// Verifies the target, refuses unacknowledged losses, stops every chat's work
/// in it, checks the losses again, removes it, then re-announces those chats.
pub(super) async fn validate_and_delete_worktree(
    ctx: &Arc<AppCtx>,
    target: WorktreeTarget<'_>,
    branch_name: Option<String>,
) -> Result<(), Refusal> {
    let WorktreeTarget {
        project_id,
        project_path,
        worktree_path,
        acknowledged,
    } = target;
    let found = delete_guard::registered_worktree(project_path, worktree_path, branch_name).await?;
    let first = delete_guard::review(ctx, project_path, &found).await?;
    let force = delete_guard::forced(&first, acknowledged)?;

    kill_worktree_tasks(ctx, &first.users).await;
    let cm = &ctx.chat.chat_manager;
    cm.stop_services_of(&first.users).await;
    let aliases = [worktree_path, found.listed_path.as_str()];
    let same_project = cm
        .stop_worktree_services_with_aliases(project_id, &found.real_path, &aliases)
        .await
        .map_err(|error| crate::respond::ApiError::internal("stopping worktree services", error))?;

    let now = delete_guard::review(ctx, project_path, &found).await?;
    let now = delete_guard::unchanged(&first, now)?;
    let removed = delete_guard::remove(project_path, &found, &now, force).await;
    // expected: an unreadable path reads as present, so its chats stay bound
    let gone = !tokio::fs::try_exists(&found.real_path)
        .await
        .unwrap_or(true);
    if removed.is_ok() || gone {
        let chats: BTreeSet<&str> = now
            .users
            .iter()
            .map(|user| user.chat_id.as_str())
            .chain(same_project.iter().map(String::as_str))
            .collect();
        for chat_id in chats {
            cm.emit_worktree_deleted(chat_id);
        }
    }
    removed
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
