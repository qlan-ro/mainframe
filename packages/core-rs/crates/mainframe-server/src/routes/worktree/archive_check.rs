//! What an archive that deletes the worktree would do, before the person decides.

use super::delete_text::UNLISTED;
use super::*;
use crate::respond::ApiError;
use mainframe_services::workspace::{
    BranchWork, LinkedFile, LooseCommit, branch_tip, branch_work, changed_copies, default_branch,
    refresh_default_branch, work_lost_by_removal,
};
use serde::Serialize;

/// The names the question shows. More only make it longer.
const NAMED_COMMITS: usize = 5;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Check {
    path: String,
    /// Why the worktree has to stay. `None` when an archive may delete it.
    reason: Option<String>,
    /// The branch stays, because `unmerged` says what only it or a remote has.
    keep_branch: bool,
    /// The default branch the commits were compared with.
    base: Option<String>,
    unmerged: Vec<String>,
    unmerged_count: usize,
    /// Finished sub-agents that are archived along.
    helpers: usize,
    /// Files the chat links to that git doesn't keep. They stay with the session.
    linked_files: Vec<LinkedFile>,
    /// Ignored files, like `.env`, that the project lacks or has otherwise, and linked ones that get
    /// no copy. They go with the worktree.
    changed_copies: Vec<String>,
}

pub(super) async fn check(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let chat = ctx
        .chat
        .chat_manager
        .try_get_chat(&id)?
        .ok_or_else(ApiError::chat_not_found)?;
    let Some(path) = chat.worktree_path.clone() else {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "This session has no worktree",
        ));
    };
    let project = match chat.bound_project_path.clone() {
        Some(path) => path,
        None => ctx.require_project(&chat.project_id).await?.path,
    };
    let branch = chat.branch_name.as_deref();
    let found = match delete_target::registered_worktree(&project, &path, branch).await {
        Ok(found) => found,
        Err(error) => {
            return Ok(ok(Check {
                path,
                reason: Some(stays_because(&error)),
                ..Default::default()
            }));
        }
    };
    let mut check = Check {
        reason: blocker(&ctx, &chat, &project, &found).await?,
        path,
        ..Default::default()
    };
    if check.reason.is_none() {
        describe_losses(&ctx, &chat, &project, &found, &mut check).await?;
    }
    Ok(ok(check))
}

fn stays_because(error: &ApiError) -> String {
    match error {
        ApiError::Conflict(message) if message == delete_target::OTHER_BRANCH => {
            "it has another branch checked out than this session’s".into()
        }
        _ => "git doesn’t list it as a worktree of this project, so it can’t be checked".into(),
    }
}

/// The first thing that keeps the worktree. What its branch holds is compared later, once.
async fn blocker(
    ctx: &AppCtx,
    chat: &mainframe_types::chat::Chat,
    project: &str,
    found: &delete_target::RegisteredWorktree,
) -> Result<Option<String>, ApiError> {
    let users = ctx
        .chat
        .chat_manager
        .worktree_users(&found.real_path)
        .await
        .map_err(|e| ApiError::internal("checking worktree sessions", e))?;
    let mut others = users.iter().filter(|user| {
        let side_chat = chat.side_chat_id.as_deref() == Some(user.chat_id.as_str());
        user.chat_id != chat.id && !side_chat && !user.finished_helper
    });
    if let Some(user) = others.next() {
        return Ok(Some(match user.helper {
            true => "a sub-agent still works in it".into(),
            false => "another open session uses it".into(),
        }));
    }
    let losses = work_lost_by_removal(project, &found.real_path, None).await;
    let first = losses.first();
    Ok(first.map(|loss| delete_text::describe(loss, "")))
}

async fn describe_losses(
    ctx: &AppCtx,
    chat: &mainframe_types::chat::Chat,
    project: &str,
    found: &delete_target::RegisteredWorktree,
    check: &mut Check,
) -> Result<(), ApiError> {
    if let Some(branch) = &found.branch {
        let Some(work) = compared(project, branch).await else {
            check.reason = Some("git couldn’t compare its branch".into());
            return Ok(());
        };
        check.keep_branch = !work.is_saved();
        check.base = work.base;
        check.unmerged_count = work.missing.len();
        let named = work.missing.into_iter().take(NAMED_COMMITS);
        check.unmerged = named.map(|LooseCommit { subject, .. }| subject).collect();
    }
    let manager = &ctx.chat.chat_manager;
    check.helpers = manager.finished_helpers(&chat.id)?.len();
    let linked = match manager.linked_files_in(&found.real_path).await {
        Ok(linked) => linked,
        Err(error) => {
            check.reason = Some(error.to_string());
            return Ok(());
        }
    };
    match changed_copies(project, &found.real_path, &linked).await {
        Some(copies) => check.changed_copies = copies,
        None => check.reason = Some(UNLISTED.into()),
    }
    check.linked_files = linked.kept;
    Ok(())
}

/// Reads origin once when commits look unmerged: the merge may have happened on the server.
async fn compared(project: &str, branch: &str) -> Option<BranchWork> {
    let tip = branch_tip(project, branch).await?;
    let work = branch_work(project, branch, &tip).await?;
    if work.is_saved() {
        return Some(work);
    }
    let Some(base) = default_branch(project).await else {
        return Some(work);
    };
    if !refresh_default_branch(project, &base).await {
        return Some(work);
    }
    branch_work(project, branch, &tip).await
}
