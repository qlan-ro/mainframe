mod archive_check;
mod attach;
mod delete;
mod delete_guard;
mod delete_target;
mod delete_text;
mod setup;
mod space;
mod space_review;

pub use space::SpaceReport;

use attach::attach_worktree;

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde::Deserialize;

use mainframe_acp::session_setup::same_path;
use mainframe_services::workspace::get_worktrees;
use mainframe_types::worktree_setup::WorktreeChoice;

use crate::ctx::AppCtx;
use crate::orchestration_deps::branch_name_ok;
use crate::respond::{fail, ok, ok_empty};
use crate::routes::body::parse_body;
use crate::routes::git_scope::{GitScopeQuery, resolve_git_body, resolve_git_root};

#[derive(Deserialize)]
struct WorktreeBody {
    #[serde(rename = "baseBranch")]
    base_branch: Option<String>,
    #[serde(rename = "branchName")]
    branch_name: Option<String>,
    /// The ignored files to copy. Absent copies what is kept for the project.
    #[serde(rename = "copyFiles")]
    copy_files: Option<Vec<String>>,
    /// What to run in it first. Absent runs what is kept for the project.
    commands: Option<Vec<String>>,
}

// Parse + validate the enable/fork body, returning the base branch, the branch's
// name and what the worktree gets. The first failing check wins.
fn validate_enable_fork(
    body: &Bytes,
) -> Result<(String, String, WorktreeChoice), crate::respond::ApiError> {
    let Some(b) = parse_body::<WorktreeBody>(body) else {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "Invalid input",
        ));
    };
    let Some(base) = b.base_branch.filter(|s| !s.is_empty()) else {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "Base branch is required",
        ));
    };
    let choice = WorktreeChoice {
        copy: b.copy_files,
        commands: b.commands,
        attended: true,
    };
    match b.branch_name.as_deref() {
        Some(name) if branch_name_ok(name) => Ok((base, name.to_string(), choice)),
        Some("") | None => Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "Branch name is required",
        )),
        _ => Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "Invalid branch name",
        )),
    }
}

async fn enable_worktree(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let (base, branch, choice) = match validate_enable_fork(&body) {
        Ok(v) => v,
        Err(resp) => return resp.into_response(),
    };
    let cm = &ctx.chat.chat_manager;
    match cm.enable_chosen_worktree(&id, &base, &branch, choice).await {
        Ok(()) => ok_empty(),
        Err(err) => crate::respond::fail_domain(format!("enable-worktree failed id={id}"), &err),
    }
}

async fn disable_worktree(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let cm = &ctx.chat.chat_manager;
    match cm.disable_worktree(&id).await {
        Ok(()) => ok_empty(),
        Err(err) => crate::respond::fail_domain(format!("disable-worktree failed id={id}"), &err),
    }
}

async fn fork_worktree(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let (base, branch, _) = match validate_enable_fork(&body) {
        Ok(v) => v,
        Err(resp) => return resp.into_response(),
    };
    let cm = &ctx.chat.chat_manager;
    match cm.fork_to_worktree(&id, &base, &branch).await {
        Ok(new_chat_id) => ok(serde_json::json!({ "chatId": new_chat_id })),
        Err(err) => crate::respond::fail_domain(format!("fork-worktree failed id={id}"), &err),
    }
}

async fn list_worktrees(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<GitScopeQuery>,
) -> Response {
    let path = match resolve_git_root(&ctx, &id, q.chat_id.as_deref(), q.folder.as_deref()).await {
        Ok(path) => path,
        Err(resp) => return resp.into_response(),
    };
    let worktrees = get_worktrees(&path).await;
    let root_canon = tokio::fs::canonicalize(&path).await.ok();
    let mut filtered = Vec::with_capacity(worktrees.len());
    for wt in worktrees.into_iter().skip(1) {
        if same_path(&wt.path, &path) {
            continue;
        }
        if let Some(ref root_c) = root_canon
            && tokio::fs::canonicalize(&wt.path).await.ok().as_ref() == Some(root_c)
        {
            continue;
        }
        filtered.push(wt);
    }
    ok(serde_json::json!({ "worktrees": filtered }))
}

#[derive(Deserialize)]
struct DeleteWorktreeBody {
    #[serde(rename = "worktreePath")]
    worktree_path: Option<String>,
    #[serde(rename = "branchName")]
    branch_name: Option<String>,
    acknowledged: Option<String>,
}

async fn delete_worktree(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<GitScopeQuery>,
    body: Bytes,
) -> Response {
    let (project_path, val) = match resolve_git_body(&ctx, &id, &q, &body, true).await {
        Ok(resolved) => resolved,
        Err(resp) => return resp.into_response(),
    };
    let parsed = serde_json::from_value::<DeleteWorktreeBody>(val).unwrap_or(DeleteWorktreeBody {
        worktree_path: None,
        branch_name: None,
        acknowledged: None,
    });
    let Some(worktree_path) = parsed.worktree_path.filter(|s| !s.is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid input");
    };
    let target = delete::WorktreeTarget {
        project_id: &id,
        project_path: &project_path,
        worktree_path: &worktree_path,
        acknowledged: parsed.acknowledged.as_deref(),
    };
    match delete::validate_and_delete_worktree(&ctx, target, parsed.branch_name).await {
        Ok(removal) => {
            let branch_kept = removal == mainframe_services::workspace::WorktreeRemoval::BranchKept;
            ok(serde_json::json!({ "branchKept": branch_kept }))
        }
        Err(err) => err.into_response(),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{id}/archive-check", get(archive_check::check))
        .route("/api/chats/{id}/enable-worktree", post(enable_worktree))
        .route("/api/chats/{id}/disable-worktree", post(disable_worktree))
        .route("/api/chats/{id}/fork-worktree", post(fork_worktree))
        .merge(setup::router())
        .merge(space::router())
        .route("/api/projects/{id}/git/worktrees", get(list_worktrees))
        .route("/api/chats/{id}/attach-worktree", post(attach_worktree))
        .route(
            "/api/projects/{id}/git/delete-worktree",
            post(delete_worktree),
        )
}

#[cfg(test)]
#[path = "worktree_tests.rs"]
mod tests;
