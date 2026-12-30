//! Whether a worktree can go when its branch stays, and the few words that say why not.

use std::collections::BTreeSet;
use std::path::Path;
use std::time::{Duration, SystemTime};

use mainframe_chat::WorktreeUser;
use mainframe_services::workspace::{
    RemovalLoss, changed_copies, folder_space, work_lost_by_removal,
};
use mainframe_types::chat::Chat;
use serde::Serialize;

use super::delete_target::registered_worktree;
use super::space::{Found, chats_of};
use crate::ctx::AppCtx;
use crate::respond::ApiError;

const WEEK: Duration = Duration::from_secs(7 * 24 * 60 * 60);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Stays {
    pub reason: String,
    /// Nothing would be lost, but someone used it in the last seven days.
    pub used_this_week: bool,
}

impl Stays {
    fn because(reason: impl Into<String>) -> Option<Self> {
        Some(Self {
            reason: reason.into(),
            used_this_week: false,
        })
    }
}

pub(super) struct Review {
    pub title: String,
    pub bytes: u64,
    pub stays: Option<Stays>,
    pub users: Vec<WorktreeUser>,
}

pub(super) async fn review(ctx: &AppCtx, found: &Found) -> Result<Review, ApiError> {
    let users = users(ctx, &found.path).await?;
    let chats = chats_of(ctx, &found.path).await?;
    let space = folder_space(&found.path).await;
    let mut stays = work_in(ctx, found, &users).await?;
    if stays.is_none() {
        stays = match &space {
            Err(error) => {
                tracing::warn!(%error, path = %found.path, "could not measure the worktree");
                Stays::because("its folder can’t be read")
            }
            Ok(space) => used_this_week(space.changed, &chats).then(|| Stays {
                reason: "used this week".into(),
                used_this_week: true,
            }),
        };
    }
    Ok(Review {
        title: title(found, chats),
        bytes: space.map_or(0, |space| space.bytes),
        stays,
        users,
    })
}

pub(super) async fn users(ctx: &AppCtx, path: &str) -> Result<Vec<WorktreeUser>, ApiError> {
    let users = ctx.chat.chat_manager.worktree_users(path).await;
    users.map_err(|error| ApiError::internal("listing the worktree's sessions", error))
}

fn used_this_week(changed: Option<SystemTime>, chats: &[Chat]) -> bool {
    let Some(week_ago) = SystemTime::now().checked_sub(WEEK) else {
        return true;
    };
    let session = |chat: &Chat| {
        // A time that can't be read counts as now.
        chrono::DateTime::parse_from_rfc3339(&chat.updated_at)
            .map_or(true, |at| SystemTime::from(at) > week_ago)
    };
    changed.is_some_and(|at| at > week_ago) || chats.iter().any(session)
}

fn title(found: &Found, chats: Vec<Chat>) -> String {
    let mut titled: Vec<_> = chats
        .into_iter()
        .filter(|chat| {
            !chat.is_delegated() && chat.parent_chat_id.as_ref().is_none_or(Option::is_none)
        })
        .filter_map(|chat| Some((chat.updated_at, chat.title?)))
        .collect();
    titled.sort();
    match titled.pop() {
        Some((_, title)) => title,
        None => Path::new(&found.path).file_name().map_or_else(
            || found.path.clone(),
            |name| name.to_string_lossy().into_owned(),
        ),
    }
}

/// What keeps the worktree whatever its age. Nothing found means its work is on a branch.
pub(super) async fn work_in(
    ctx: &AppCtx,
    found: &Found,
    users: &[WorktreeUser],
) -> Result<Option<Stays>, ApiError> {
    let manager = &ctx.chat.chat_manager;
    let working = users
        .iter()
        .any(|user| user.helper && !user.finished_helper)
        || manager
            .anyone_works(users)
            .map_err(|error| ApiError::internal("checking the worktree's sessions", error))?;
    if working {
        return Ok(Stays::because("a session works in it"));
    }
    if holds_a_project(ctx, &found.path).await? {
        return Ok(Stays::because("a project’s folder"));
    }
    if registered_worktree(&found.root, &found.path, None)
        .await
        .is_err()
    {
        return Ok(Stays::because("Git can’t check it"));
    }
    if let Some(loss) = work_lost_by_removal(&found.root, &found.path, None)
        .await
        .first()
    {
        return Ok(Stays::because(in_short(loss)));
    }
    Ok(ignored_work_in(ctx, found).await)
}

/// Ignored files that only this worktree has, except those its sessions keep.
async fn ignored_work_in(ctx: &AppCtx, found: &Found) -> Option<Stays> {
    for project in BTreeSet::from([&found.main, &found.root]) {
        let mut copies = changed_copies(project, &found.path, &[]).await;
        if copies.as_ref().is_some_and(|copies| !copies.is_empty()) {
            // Reading the sessions takes long, and most worktrees don't need it.
            copies = match ctx.chat.chat_manager.linked_files_in(&found.path).await {
                Ok(linked) => changed_copies(project, &found.path, &linked).await,
                Err(error) => {
                    tracing::warn!(%error, path = %found.path, "could not read the worktree's sessions");
                    return Stays::because("its session can’t be read");
                }
            };
        }
        match copies.as_deref() {
            None => return Stays::because("Git can’t check it"),
            Some([]) => {}
            Some([file]) => return Stays::because(format!("{file} changed here")),
            Some(files) => {
                let count = files.len();
                return Stays::because(format!("{count} ignored files changed here"));
            }
        }
    }
    None
}

async fn holds_a_project(ctx: &AppCtx, worktree: &str) -> Result<bool, ApiError> {
    let folders = ctx.core.db.call(|db| {
        let mut folders = Vec::new();
        for project in db.projects.list()? {
            folders.extend(db.projects.folders(&project.id)?);
            folders.push(project.path);
        }
        Ok(folders)
    });
    let Ok(worktree) = tokio::fs::canonicalize(worktree).await else {
        return Ok(true);
    };
    for folder in folders.await? {
        // expected: a project whose folder is gone is in no worktree
        if let Ok(folder) = tokio::fs::canonicalize(folder).await
            && folder.starts_with(&worktree)
        {
            return Ok(true);
        }
    }
    Ok(false)
}

fn in_short(loss: &RemovalLoss) -> String {
    match loss {
        RemovalLoss::UncommittedChanges(1) => "1 file not committed".into(),
        RemovalLoss::UncommittedChanges(count) => format!("{count} files not committed"),
        RemovalLoss::HiddenEdits => "files Git was told to skip".into(),
        RemovalLoss::WorktreeCommits(1) => "1 commit on no branch".into(),
        RemovalLoss::WorktreeCommits(count) => format!("{count} commits on no branch"),
        RemovalLoss::NestedWorktree(_) => "another worktree inside it".into(),
        RemovalLoss::NestedRepository(_) => "another repository inside it".into(),
        RemovalLoss::Submodules => "submodules inside it".into(),
        RemovalLoss::PausedRebase => "a rebase waits in it".into(),
        RemovalLoss::Locked => "locked".into(),
        RemovalLoss::BranchCommits(_) | RemovalLoss::Unreadable => "Git can’t check it".into(),
    }
}
