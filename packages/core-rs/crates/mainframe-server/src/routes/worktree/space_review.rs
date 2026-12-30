//! Whether a worktree can go when its branch stays, and the few words that say why not.

use std::collections::BTreeSet;
use std::path::Path;
use std::time::{Duration, SystemTime};

use mainframe_chat::WorktreeUser;
use mainframe_services::workspace::{
    LinkedFiles, RemovalLoss, changed_copies, folder_space, work_lost_by_removal,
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
        stays = ignored_work_in(ctx, found, false).await;
    }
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
    if stays.is_none() {
        stays = ignored_work_in(ctx, found, true).await;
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
    Ok(None)
}

/// Ignored files that only this worktree has, except those its sessions keep. Reading the sessions
/// takes long: without `linked` that waits until a file would be lost.
pub(super) async fn ignored_work_in(ctx: &AppCtx, found: &Found, linked: bool) -> Option<Stays> {
    let mut lost = only_here(found, &LinkedFiles::default()).await;
    if linked || lost.as_ref().is_some_and(|lost| !lost.is_empty()) {
        lost = match ctx.chat.chat_manager.linked_files_in(&found.path).await {
            Ok(linked) => only_here(found, &linked.without_built(&found.path)).await,
            Err(error) => {
                tracing::warn!(%error, path = %found.path, "could not read the worktree's sessions");
                return Stays::because("its session can’t be read");
            }
        };
    }
    let Some(lost) = lost else {
        return Stays::because("Git can’t check it");
    };
    let mut lost = lost.iter();
    match (lost.next(), lost.len()) {
        (None, _) => None,
        (Some(file), 0) => Stays::because(format!("{file} changed here")),
        (Some(_), more) => {
            let count = more + 1;
            Stays::because(format!("{count} ignored files changed here"))
        }
    }
}

/// What the project or the repository's first checkout lacks or has otherwise.
async fn only_here(found: &Found, linked: &LinkedFiles) -> Option<BTreeSet<String>> {
    let mut lost = BTreeSet::new();
    let projects: BTreeSet<_> = found.main.iter().chain([&found.root]).collect();
    for project in projects {
        lost.extend(changed_copies(project, &found.path, linked).await?);
    }
    Some(lost)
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
