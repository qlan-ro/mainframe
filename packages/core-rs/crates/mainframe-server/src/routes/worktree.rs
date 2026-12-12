mod attach;
mod delete_guard;

use attach::attach_worktree;

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde::Deserialize;

use mainframe_background_tasks::kill::{KillTasksForChatArgs, SessionLike, kill_tasks_for_chat};
use mainframe_services::workspace::get_worktrees;

use crate::ctx::AppCtx;
use crate::orchestration_deps::branch_name_ok;
use crate::respond::{fail, ok, ok_empty};
use crate::routes::body::parse_body;

async fn project_path(
    ctx: &Arc<AppCtx>,
    project_id: &str,
) -> Result<Option<String>, crate::respond::ApiError> {
    let pid = project_id.to_string();
    match ctx.core.db.call(move |db| db.projects.get(&pid)).await {
        Ok(project) => Ok(project.map(|p| p.path)),
        Err(err) => Err(crate::respond::ApiError::internal("get project", &err)),
    }
}

#[derive(Deserialize)]
struct WorktreeBody {
    #[serde(rename = "baseBranch")]
    base_branch: Option<String>,
    #[serde(rename = "branchName")]
    branch_name: Option<String>,
}

// Parse + validate the enable/fork body, returning the (baseBranch, branchName)
// pair. The first failing check wins.
fn validate_enable_fork(body: &Bytes) -> Result<(String, String), crate::respond::ApiError> {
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
    match b.branch_name.as_deref() {
        Some(name) if branch_name_ok(name) => Ok((base, name.to_string())),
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
    let (base, branch) = match validate_enable_fork(&body) {
        Ok(v) => v,
        Err(resp) => return resp.into_response(),
    };
    let cm = &ctx.chat.chat_manager;
    match cm.enable_worktree(&id, &base, &branch).await {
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
    let (base, branch) = match validate_enable_fork(&body) {
        Ok(v) => v,
        Err(resp) => return resp.into_response(),
    };
    let cm = &ctx.chat.chat_manager;
    match cm.fork_to_worktree(&id, &base, &branch).await {
        Ok(new_chat_id) => ok(serde_json::json!({ "chatId": new_chat_id })),
        Err(err) => crate::respond::fail_domain(format!("fork-worktree failed id={id}"), &err),
    }
}

async fn list_worktrees(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let path = match project_path(&ctx, &id).await {
        Ok(Some(path)) => path,
        Ok(None) => return crate::respond::ApiError::project_not_found().into_response(),
        Err(resp) => return resp.into_response(),
    };
    let worktrees = get_worktrees(&path).await;
    let filtered: Vec<_> = worktrees.into_iter().filter(|wt| wt.path != path).collect();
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
    body: Bytes,
) -> Response {
    let project_path = match project_path(&ctx, &id).await {
        Ok(Some(path)) => path,
        Ok(None) => return crate::respond::ApiError::project_not_found().into_response(),
        Err(resp) => return resp.into_response(),
    };
    let parsed = parse_body::<DeleteWorktreeBody>(&body).unwrap_or(DeleteWorktreeBody {
        worktree_path: None,
        branch_name: None,
        acknowledged: None,
    });
    let Some(worktree_path) = parsed.worktree_path.filter(|s| !s.is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid input");
    };
    let target = WorktreeTarget {
        project_id: &id,
        project_path: &project_path,
        worktree_path: &worktree_path,
        acknowledged: parsed.acknowledged.as_deref(),
    };
    match validate_and_delete_worktree(&ctx, target, parsed.branch_name).await {
        Ok(()) => ok_empty(),
        Err(err) => err.into_response(),
    }
}

struct WorktreeTarget<'a> {
    project_id: &'a str,
    project_path: &'a str,
    worktree_path: &'a str,
    acknowledged: Option<&'a str>,
}

/// Canonicalize + registry-validate the worktree, kill each affected chat's
/// background tasks, remove the worktree, then re-broadcast `chat.updated` for
/// chats that pointed at it. `Err` carries the message the route surfaces as a
/// 400, or as a 409 naming the work a delete would lose until the caller sends it back.
async fn validate_and_delete_worktree(
    ctx: &Arc<AppCtx>,
    target: WorktreeTarget<'_>,
    branch_name: Option<String>,
) -> Result<(), crate::respond::ApiError> {
    let WorktreeTarget {
        project_id,
        project_path,
        worktree_path,
        acknowledged,
    } = target;
    let found = delete_guard::registered_worktree(project_path, worktree_path, branch_name).await?;
    let lost =
        delete_guard::lost_work(ctx, project_path, &found.real_path, found.branch.as_deref()).await;
    let force = delete_guard::forced(lost, acknowledged)?;
    kill_worktree_tasks(ctx, project_id, worktree_path, &found.real_path).await?;

    let cm = &ctx.chat.chat_manager;
    let affected = cm
        .stop_worktree_services_with_aliases(
            project_id,
            &found.real_path,
            &[worktree_path, &found.listed_path],
        )
        .await?;
    delete_guard::remove(
        project_path,
        &found.real_path,
        found.branch.as_deref(),
        force,
        acknowledged,
    )
    .await?;
    for chat_id in affected {
        cm.emit_worktree_deleted(&chat_id);
    }
    Ok(())
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{id}/enable-worktree", post(enable_worktree))
        .route("/api/chats/{id}/disable-worktree", post(disable_worktree))
        .route("/api/chats/{id}/fork-worktree", post(fork_worktree))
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

async fn kill_worktree_tasks(
    ctx: &Arc<AppCtx>,
    project_id: &str,
    worktree_path: &str,
    real_worktree_path: &str,
) -> Result<(), crate::respond::ApiError> {
    // Kill background tasks for every chat whose worktree resolves to this one.
    let pid = project_id.to_string();
    let chats = ctx.core.db.call(move |db| db.chats.list(&pid)).await?;
    for chat in chats {
        let Some(chat_wt) = chat.worktree_path.clone() else {
            continue;
        };
        // Match by realpath equality, falling back to raw-string equality (so a
        // request path like '/wt/x/', a symlinked alias, or a worktree already gone
        // from disk still sweeps the chat's tracker entries).
        let canonical_match = matches!(
            tokio::fs::canonicalize(&chat_wt).await,
            Ok(real) if real.to_string_lossy() == real_worktree_path
        );
        if !(canonical_match || chat_wt == worktree_path) {
            continue;
        }
        let session = ctx
            .chat
            .chat_manager
            .get_session_for_chat(&chat.id)
            .map(crate::session_kill_bridge::SessionKillBridge);
        let session_ref = session.as_ref().map(|s| s as &dyn SessionLike);
        kill_tasks_for_chat(KillTasksForChatArgs {
            chat_id: &chat.id,
            // canonical path so the sweep targets the right spool prefix.
            worktree_path: Some(real_worktree_path),
            session: session_ref,
            tracker: &ctx.core.background_tasks,
        })
        .await;
    }

    Ok(())
}
