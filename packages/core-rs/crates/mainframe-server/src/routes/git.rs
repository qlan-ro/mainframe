//! The 5 git-read endpoints (status/working-stat/branch/branch-diffs/diff).
//!
//! Also the crate-local home of the effective-path resolution helpers that
//! `git_write` and `git_chat` share. They resolve paths from the `mainframe-db`
//! chats/projects repos plus `mainframe-services::workspace::is_worktree_present`,
//! not through the `ChatManager`.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use mainframe_db::DbError;
use mainframe_git::{DiffEntry, GitServiceError, ListedFile, is_not_git_repo};
use mainframe_types::git::{ActiveOperation, WorkingStat};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::async_err::internal_error;
use crate::ctx::AppCtx;
use crate::respond::ok;
pub(crate) use crate::routes::git_scope::{GitScopeQuery as ChatIdQuery, resolve_git_path};
#[path = "git_checkout.rs"]
mod git_checkout;
#[path = "git_diff.rs"]
mod git_diff;

// ── shared helpers (crate-local; used by git_write + git_chat) ────────────────

/// Whether a `GitServiceError` means "not a git repository": only a wrapped
/// `exec_git` failure whose stderr names "not a git repository" qualifies.
pub(crate) fn is_not_git_repo_err(err: &GitServiceError) -> bool {
    matches!(err, GitServiceError::Exec(e) if is_not_git_repo(e))
}

/// The git error string the git-write/git-chat routes leak in their non-opaque
/// failure envelopes.
pub(crate) fn git_error_message(err: &GitServiceError) -> String {
    err.to_string()
}

pub(super) fn diff_too_large() -> Response {
    crate::respond::fail(
        StatusCode::PAYLOAD_TOO_LARGE,
        "Diff exceeds the file or comparison size limit",
    )
}

pub(super) async fn read_diff_blob(
    svc: &mainframe_git::GitService,
    object: &str,
    limit: u64,
) -> Result<String, Response> {
    match svc.object_size(object).await {
        Ok(size) if size > limit => return Err(diff_too_large()),
        Ok(_) => {}
        Err(_) => return Ok(String::new()),
    }
    match svc.show(object).await {
        Ok(text) if text.len() as u64 > limit => Err(diff_too_large()),
        Ok(text) => Ok(text),
        Err(_) => Ok(String::new()),
    }
}

/// The project-scoped effective-path resolver.
/// `Ok(None)` covers project-not-found, the cross-project guard, and a deleted
/// worktree (callers disambiguate via [`chat_worktree_missing`]).
pub(crate) async fn get_effective_path(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
) -> Result<Option<String>, DbError> {
    match ctx.resolve_scope(project_id, chat_id).await {
        Ok(scope) => Ok(Some(scope.path)),
        Err(mainframe_services::workspace::ScopeError::Database(error)) => Err(error),
        Err(_) => Ok(None),
    }
}

pub(crate) async fn resolve_chat_path(
    ctx: &AppCtx,
    chat_id: &str,
) -> Result<Option<String>, DbError> {
    let cid = chat_id.to_owned();
    let Some(chat) = ctx.core.db.call(move |db| db.chats.get(&cid)).await? else {
        return Ok(None);
    };
    get_effective_path(ctx, &chat.project_id, Some(chat_id)).await
}

pub(crate) async fn chat_worktree_missing(ctx: &AppCtx, chat_id: &str) -> Result<bool, DbError> {
    let cid = chat_id.to_owned();
    let Some(chat) = ctx.core.db.call(move |db| db.chats.get(&cid)).await? else {
        return Ok(false);
    };
    match ctx.resolve_scope(&chat.project_id, Some(chat_id)).await {
        Err(mainframe_services::workspace::ScopeError::Database(error)) => Err(error),
        Err(mainframe_services::workspace::ScopeError::WorktreeMissing(_)) => Ok(true),
        _ => Ok(false),
    }
}

// ── handlers ─────────────────────────────────────────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusResult {
    files: Vec<ListedFile>,
    tree_state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    active_operation: Option<ActiveOperation>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct BranchDiffs {
    branch: Option<String>,
    base_branch: Option<String>,
    merge_base: Option<String>,
    files: Vec<DiffEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    active_operation: Option<ActiveOperation>,
}

/// `GET /api/projects/:id/git/status`.
async fn status(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
) -> Response {
    let base_path =
        match resolve_git_path(&ctx, &id, q.chat_id.as_deref(), q.folder.as_deref()).await {
            Ok(p) => p,
            Err(e) => return e.into_response(),
        };
    let git = ctx.core.git.for_project(base_path.clone());
    match git.working_tree().await {
        Ok(mut tree) => {
            git.name_moves(&mut tree).await;
            ok(StatusResult {
                files: tree.files,
                tree_state: tree.tree_state,
                active_operation: tree.active_operation,
            })
        }
        Err(e) => {
            if !is_not_git_repo_err(&e) {
                tracing::warn!(error = %e, base_path, "Failed to get git status");
            }
            ok(json!({ "files": [], "error": "Not a git repository" }))
        }
    }
}

/// `GET /api/projects/:id/git/working-stat`.
async fn working_stat(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
) -> Response {
    let base_path =
        match resolve_git_path(&ctx, &id, q.chat_id.as_deref(), q.folder.as_deref()).await {
            Ok(p) => p,
            Err(e) => return e.into_response(),
        };
    match ctx
        .core
        .git
        .for_project(base_path.clone())
        .working_stat()
        .await
    {
        Ok(stat) => ok(stat),
        Err(e) if is_not_git_repo_err(&e) => ok(WorkingStat {
            files: Vec::new(),
            total_additions: 0,
            total_deletions: 0,
        }),
        Err(e) => crate::respond::fail_internal(
            format!("Failed to compute working stat base_path={}", base_path),
            &e,
            git_error_message(&e),
        ),
    }
}

/// `GET /api/projects/:id/git/branch`.
async fn branch(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
) -> Response {
    let base_path =
        match resolve_git_path(&ctx, &id, q.chat_id.as_deref(), q.folder.as_deref()).await {
            Ok(p) => p,
            Err(e) => return e.into_response(),
        };
    match ctx
        .core
        .git
        .for_project(base_path.clone())
        .current_branch()
        .await
    {
        Ok(b) => ok(json!({ "branch": b })),
        Err(e) => {
            if !is_not_git_repo_err(&e) {
                tracing::warn!(error = %e, base_path, "Failed to get git branch");
            }
            ok(json!({ "branch": null }))
        }
    }
}

/// `GET /api/projects/:id/git/branch-diffs`.
async fn branch_diffs(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
) -> Response {
    let base_path =
        match resolve_git_path(&ctx, &id, q.chat_id.as_deref(), q.folder.as_deref()).await {
            Ok(p) => p,
            Err(e) => return e.into_response(),
        };
    let svc = ctx.core.git.for_project(base_path.clone());
    match compute_branch_diffs(&svc).await {
        Ok(v) => ok(v),
        Err(e) => {
            if !is_not_git_repo_err(&e) {
                tracing::warn!(error = %e, base_path, "Failed to compute branch diffs");
            }
            ok(BranchDiffs::default())
        }
    }
}

async fn compute_branch_diffs(
    svc: &mainframe_git::GitService,
) -> Result<BranchDiffs, GitServiceError> {
    let active_operation = svc.active_operation().await;
    let branch = svc.current_branch().await?;
    let mut diffs = BranchDiffs {
        branch: Some(branch.clone()),
        active_operation,
        ..BranchDiffs::default()
    };
    // HEAD is not the branch while a rebase is stopped.
    if active_operation == Some(ActiveOperation::Rebase) {
        return Ok(diffs);
    }
    if let Some(base) = svc.detect_base_branch().await?
        && branch != base.base_branch
    {
        diffs.files = svc
            .diff_name_status(&format!("{}..HEAD", base.merge_base), &[])
            .await?;
        diffs.base_branch = Some(base.base_branch);
        diffs.merge_base = Some(base.merge_base);
    }
    Ok(diffs)
}

/// The 5 git-read routes. `git_write` / `git_chat` are mounted separately in
/// `http.rs`.
pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/projects/{id}/git/branch-diffs", get(branch_diffs))
        .route(
            "/api/projects/{id}/git/checkout",
            get(git_checkout::checkout),
        )
        .route("/api/projects/{id}/git/status", get(status))
        .route("/api/projects/{id}/git/working-stat", get(working_stat))
        .route("/api/projects/{id}/git/branch", get(branch))
        .route("/api/projects/{id}/git/diff", get(git_diff::diff))
}
