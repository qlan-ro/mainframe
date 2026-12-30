//! What a new worktree gets: the ignored files to copy and the commands to
//! run first. The form reads and keeps the choice, and a session whose setup
//! runs or failed is told to go on.

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use mainframe_services::workspace::{
    command_lines, ignored_files, keep_commands, keep_ignored, kept_commands, suggested_install,
};
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::{fail, fail_internal, ok, ok_empty};
use crate::routes::git_scope::{GitScopeQuery, resolve_git_root};

async fn read_choice(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<GitScopeQuery>,
) -> Response {
    let folder = match resolve_git_root(&ctx, &id, q.chat_id.as_deref(), q.folder.as_deref()).await
    {
        Ok(folder) => folder,
        Err(refused) => return refused.into_response(),
    };
    let files = match ignored_files(&folder).await {
        Ok(files) => files,
        Err(error) => return fail(StatusCode::BAD_REQUEST, error.to_string()),
    };
    let files: Vec<_> = files
        .into_iter()
        .map(|(path, copied)| json!({ "path": path, "copied": copied }))
        .collect();
    let suggested = suggested_install(&folder).await;
    let kept = kept_commands(&ctx.core.db, &folder).await;
    let commands =
        kept.unwrap_or_else(|| suggested.iter().map(|(_, run)| (*run).to_owned()).collect());
    let lock_file = suggested
        .filter(|(_, run)| commands == [*run])
        .map(|(file, _)| file);
    ok(json!({ "files": files, "commands": commands, "lockFile": lock_file }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Choice {
    copy_files: Option<Vec<String>>,
    commands: Option<String>,
}

async fn keep_choice(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<GitScopeQuery>,
    Json(choice): Json<Choice>,
) -> Response {
    let folder = match resolve_git_root(&ctx, &id, q.chat_id.as_deref(), q.folder.as_deref()).await
    {
        Ok(folder) => folder,
        Err(refused) => return refused.into_response(),
    };
    if let Some(files) = choice.copy_files
        && let Err(error) = keep_ignored(&folder, &files).await
    {
        tracing::warn!(%error, "the files for new worktrees were not kept");
        return fail(StatusCode::BAD_REQUEST, error.to_string());
    }
    if let Some(commands) = choice.commands
        && let Err(error) = keep_commands(&ctx.core.db, &folder, &command_lines(&commands)).await
    {
        return fail_internal(
            "worktree commands not kept",
            &error,
            "Couldn’t keep the commands for new worktrees.",
        );
    }
    ok_empty()
}

async fn waiting(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    ok(ctx.chat.chat_manager.worktree_setups().waiting(&id))
}

async fn retry(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, _: Bytes) -> Response {
    ctx.chat.chat_manager.worktree_setups().retry(&id);
    ok_empty()
}

async fn start_now(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, _: Bytes) -> Response {
    ctx.chat.chat_manager.worktree_setups().start_now(&id);
    ok_empty()
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/projects/{id}/worktree-setup",
            get(read_choice).put(keep_choice),
        )
        .route("/api/chats/{id}/worktree-setup", get(waiting))
        .route("/api/chats/{id}/worktree-setup/retry", post(retry))
        .route("/api/chats/{id}/worktree-setup/start", post(start_now))
}
