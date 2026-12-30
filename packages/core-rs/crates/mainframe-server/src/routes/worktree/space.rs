//! How much the worktrees take, which of them can go, and deleting one of those.
//! Branches always stay.

use std::collections::{BTreeMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post};
use futures_util::StreamExt as _;
use mainframe_chat::WorktreeUser;
use mainframe_services::workspace::{
    AgreedLoss, BranchRule, WorktreeRemoval, free_space, get_worktrees, has_checkout,
    remove_worktree_keeping_work,
};
use mainframe_types::sync::LockExt as _;
use serde::{Deserialize, Serialize};

use super::delete_target::registered_worktree;
use super::delete_text::STILL_RUNNING;
use super::space_review::{self, Review, Stays};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok, ok_empty};
use crate::routes::body::parse_body;

/// Reading every folder keeps the disk busy, so an answer is good for a while.
const GOOD_FOR: Duration = Duration::from_secs(10 * 60);
const FRESH: Duration = Duration::from_secs(20);
const AT_ONCE: usize = 4;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorktreeSpace {
    path: String,
    /// Its newest session's title, else its branch or folder.
    title: String,
    bytes: u64,
    stays: Option<Stays>,
}

#[derive(Default)]
pub(super) struct Report {
    /// `None` in it when the last reading failed.
    measured: Option<(Instant, Option<Vec<WorktreeSpace>>)>,
    measuring: bool,
}

#[derive(Default)]
pub struct SpaceReport(pub(super) Mutex<Report>);

/// A linked worktree and the folder of the project it was found from.
#[derive(Clone)]
pub(super) struct Found {
    pub root: String,
    /// The repository's first checkout. A bare one has none.
    pub main: Option<String>,
    /// With links resolved.
    pub path: String,
}

/// Every linked worktree of every project, once.
async fn all_worktrees(ctx: &AppCtx) -> Result<Vec<Found>, ApiError> {
    let roots = ctx.core.db.call(|db| {
        let mut roots = Vec::new();
        for project in db.projects.list()? {
            let folders = db.projects.folders(&project.id)?;
            roots.push(project.path);
            roots.extend(folders);
        }
        Ok(roots)
    });
    let mut found = BTreeMap::new();
    let mut read = HashSet::new();
    for root in roots.await? {
        if !read.insert(root.clone()) {
            continue;
        }
        let mut listed = get_worktrees(&root).await.into_iter();
        let Some(first) = listed.next() else { continue };
        let bare = has_checkout(&first.path).await == Some(false);
        let main = (!bare).then_some(first.path);
        for worktree in listed {
            // expected: git lists a worktree whose folder is gone until it is pruned
            let Ok(real) = tokio::fs::canonicalize(&worktree.path).await else {
                continue;
            };
            found.entry(real.clone()).or_insert_with(|| Found {
                root: root.clone(),
                main: main.clone(),
                path: real.to_string_lossy().into_owned(),
            });
        }
    }
    Ok(found.into_values().collect())
}

async fn measure(ctx: &AppCtx) -> Result<Vec<WorktreeSpace>, ApiError> {
    let found = all_worktrees(ctx).await?;
    let reviews = futures_util::stream::iter(found)
        .map(|found| async move {
            let Review {
                title,
                bytes,
                stays,
                ..
            } = space_review::review(ctx, &found).await?;
            Ok::<_, ApiError>(WorktreeSpace {
                path: found.path,
                title,
                bytes,
                stays,
            })
        })
        .buffer_unordered(AT_ONCE);
    let mut worktrees: Vec<_> = reviews
        .collect::<Vec<_>>()
        .await
        .into_iter()
        .collect::<Result<_, _>>()?;
    worktrees.sort_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| a.path.cmp(&b.path)));
    Ok(worktrees)
}

#[derive(Deserialize)]
struct SpaceQuery {
    #[serde(default)]
    fresh: bool,
}

async fn space(State(ctx): State<Arc<AppCtx>>, Query(query): Query<SpaceQuery>) -> Response {
    let mut report = ctx.chat.worktree_space.0.lock_recover();
    let good = |(at, found): &(Instant, Option<_>)| {
        let good_for = match (found, query.fresh) {
            (Some(_), false) => GOOD_FOR,
            (Some(_), true) | (None, false) => FRESH,
            // Asking again is a retry.
            (None, true) => Duration::ZERO,
        };
        at.elapsed() < good_for
    };
    if !report.measuring && !report.measured.as_ref().is_some_and(good) {
        report.measuring = true;
        let ctx = ctx.clone();
        tokio::spawn(async move { keep_report(&ctx).await });
    }
    let worktrees = report.measured.as_ref().map(|(_, found)| found);
    ok(serde_json::json!({ "measuring": report.measuring, "worktrees": worktrees }))
}

async fn keep_report(ctx: &Arc<AppCtx>) {
    let work = {
        let ctx = ctx.clone();
        tokio::spawn(async move { measure(&ctx).await })
    };
    let measured = work.await;
    let mut report = ctx.chat.worktree_space.0.lock_recover();
    report.measuring = false;
    let found = match measured {
        Ok(Ok(worktrees)) => Some(worktrees),
        Ok(Err(error)) => {
            tracing::warn!(?error, "could not measure the worktrees");
            None
        }
        Err(error) => {
            tracing::warn!(%error, "measuring the worktrees stopped");
            None
        }
    };
    report.measured = Some((Instant::now(), found));
}

#[derive(Deserialize)]
struct DeleteBody {
    path: String,
}

/// Deletes one worktree that can go. Anything that keeps it answers 409 with the reason.
async fn delete(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Result<Response, ApiError> {
    let Some(DeleteBody { path }) = parse_body(&body) else {
        return Err(ApiError::new(StatusCode::BAD_REQUEST, "Invalid input"));
    };
    let real = tokio::fs::canonicalize(&path).await.ok();
    let mut all = all_worktrees(&ctx).await?.into_iter();
    let Some(found) = all.find(|found| real.as_deref() == Some(found.path.as_ref())) else {
        return Err(ApiError::new(
            StatusCode::NOT_FOUND,
            "Git doesn’t list this worktree any more",
        ));
    };
    let before = space_review::review(&ctx, &found).await?;
    refuse(before.stays)?;
    stop_everything_in(&ctx, &found, &before.users).await?;
    let users = space_review::users(&ctx, &found.path).await?;
    refuse(space_review::work_in(&ctx, &found, &users).await?)?;
    refuse(space_review::ignored_work_in(&ctx, &found, true).await)?;
    remove(&ctx, &found, &users).await?;
    let mut report = ctx.chat.worktree_space.0.lock_recover();
    if let Some((_, Some(worktrees))) = &mut report.measured {
        worktrees.retain(|worktree| worktree.path != found.path);
    }
    Ok(ok_empty())
}

fn refuse(stays: Option<Stays>) -> Result<(), ApiError> {
    match stays {
        Some(stays) => Err(ApiError::new(StatusCode::CONFLICT, stays.reason)),
        None => Ok(()),
    }
}

async fn stop_everything_in(
    ctx: &Arc<AppCtx>,
    found: &Found,
    users: &[WorktreeUser],
) -> Result<(), ApiError> {
    let manager = &ctx.chat.chat_manager;
    if !manager.stop_sessions_of(users).await.is_empty() {
        return Err(ApiError::new(StatusCode::CONFLICT, STILL_RUNNING));
    }
    manager.stop_services_of(users).await;
    let chats = chats_of(ctx, &found.path).await?;
    let projects: HashSet<_> = chats.iter().map(|chat| &chat.project_id).collect();
    for project in projects {
        manager
            .stop_worktree_services_with_aliases(project, &found.path, &[])
            .await
            .map_err(|error| ApiError::internal("stopping worktree services", error))?;
    }
    Ok(())
}

pub(super) async fn chats_of(
    ctx: &AppCtx,
    path: &str,
) -> Result<Vec<mainframe_types::chat::Chat>, ApiError> {
    let chats = ctx.chat.chat_manager.chats_of_worktree(path).await;
    chats.map_err(|error| ApiError::internal("listing the worktree's sessions", error))
}

async fn remove(ctx: &AppCtx, found: &Found, users: &[WorktreeUser]) -> Result<(), ApiError> {
    let manager = &ctx.chat.chat_manager;
    if !manager.live_sessions_of(users).is_empty() {
        return Err(ApiError::new(StatusCode::CONFLICT, STILL_RUNNING));
    }
    let target = registered_worktree(&found.root, &found.path, None).await?;
    let chats = chats_of(ctx, &found.path).await?;
    let linked = manager
        .keep_linked_files_of(&found.path)
        .await
        .map_err(|error| ApiError::Conflict(error.to_string()))?;
    let agreed = AgreedLoss {
        linked: linked.without_built(&found.path),
        ..Default::default()
    };
    let (path, branch) = (&target.real_path, target.branch.as_deref());
    let kept =
        match remove_worktree_keeping_work(&found.root, path, branch, BranchRule::Keep, &agreed)
            .await
        {
            WorktreeRemoval::Removed | WorktreeRemoval::BranchKept => None,
            WorktreeRemoval::IgnoredFiles => Some("an ignored file changed here just now"),
            _ => Some("Git refused to delete it"),
        };
    if let Some(reason) = kept {
        return Err(ApiError::new(StatusCode::CONFLICT, reason));
    }
    for chat in chats {
        manager.emit_worktree_deleted(&chat.id);
    }
    Ok(())
}

async fn disk(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let free = free_space(&ctx.core.data_dir)
        .map_err(|error| ApiError::internal("reading the free disk space", error))?;
    Ok(ok(serde_json::json!({ "freeBytes": free })))
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/disk", get(disk))
        .route("/api/worktrees/space", get(space))
        .route("/api/worktrees/delete", post(delete))
}
