//! What a session changed, read from its transcript rather than from git: the
//! review modal's Session scope. Paths are relative to the chat's effective
//! path (its worktree when it has one); files outside it are dropped.
//!
//! - `GET /api/chats/:id/session-files` — every file the session wrote or
//!   edited, with a status: `added` when the session created it, `deleted` when
//!   it no longer exists, `modified` otherwise.
//! - `GET /api/chats/:id/session-diff?file=` — that file before the session's
//!   first edit and after its last (`source: "session"`). When the edits cannot
//!   be replayed (a patch no longer matches the file, which later work
//!   changed), the file at the last commit before the session started against
//!   the working tree instead (`source: "git"`).

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::get;
use mainframe_runtime::fs::is_within_base;
use mainframe_types::chat::ChatMessage;
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::fs_utils::relative_within;
use crate::own_files::OwnFiles;
use crate::respond::{ApiError, ok};
use crate::routes::git::resolve_chat_path;
use crate::session_edits::{file_edits, reconstruct};

/// The chat's effective path plus its transcript, loaded from disk so subagent
/// edits absent from the in-memory cache during an active session are included.
/// `None` for a chat with no resolvable path.
async fn load(ctx: &AppCtx, chat_id: &str) -> Result<Option<(String, Vec<ChatMessage>)>, ApiError> {
    let Some(base) = resolve_chat_path(ctx, chat_id).await? else {
        return Ok(None);
    };
    let messages = ctx.chat.chat_manager.get_messages_from_disk(chat_id).await;
    Ok(Some((base, messages)))
}

async fn exists(base: &str, file: &str) -> Result<bool, ApiError> {
    tokio::fs::try_exists(std::path::Path::new(base).join(file))
        .await
        .map_err(|err| ApiError::internal("Failed to inspect session file", &err))
}

/// The file on disk now, `None` when it no longer exists. Confined lexically
/// first, since a missing file cannot be canonicalized, then by its real path
/// when it exists, so a symlink cannot lead outside the project.
async fn read_working(own: &OwnFiles, base: &str, file: &str) -> Result<Option<String>, ApiError> {
    let base = tokio::fs::canonicalize(base)
        .await
        .map_err(|err| ApiError::internal("Failed to resolve session directory", &err))?;
    let resolved = match tokio::fs::canonicalize(base.join(file)).await {
        Ok(path) => path,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(ApiError::internal("Failed to resolve session file", &err)),
    };
    if !is_within_base(&base, &resolved) {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "Path outside project"));
    }
    own.check(&resolved).await?;
    match tokio::fs::read_to_string(&resolved).await {
        Ok(content) => Ok(Some(content)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(ApiError::internal("Failed to read session file", &err)),
    }
}

async fn session_files(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let Some((base, messages)) = load(&ctx, &id).await? else {
        return Ok(ok(json!({ "files": [] })));
    };
    let mut files = Vec::new();
    for (path, edits) in file_edits(&messages, &base) {
        let status = if !exists(&base, &path).await? {
            "deleted"
        } else if edits.first().is_some_and(|edit| edit.creates_file()) {
            "added"
        } else {
            "modified"
        };
        files.push(json!({ "path": path, "status": status }));
    }
    Ok(ok(json!({ "files": files })))
}

#[derive(Debug, Deserialize)]
struct SessionDiffQuery {
    file: String,
}

async fn session_diff(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<SessionDiffQuery>,
) -> Result<Response, ApiError> {
    let (base, messages) = load(&ctx, &id)
        .await?
        .ok_or_else(ApiError::chat_not_found)?;
    let path = relative_within(&base, &q.file)
        .ok_or_else(|| ApiError::new(StatusCode::FORBIDDEN, "Path outside project"))?;
    let working = read_working(&ctx.core.own_files, &base, &path).await?;
    let edits = file_edits(&messages, &base)
        .into_iter()
        .find_map(|(edited_path, edits)| (edited_path == path).then_some(edits))
        .unwrap_or_default();
    if let Some((original, modified)) = reconstruct(&edits, working.as_deref()) {
        return Ok(ok(
            json!({ "original": original, "modified": modified, "source": "session" }),
        ));
    }
    let started_at = ctx.require_chat(&id).await?.created_at;
    let git = ctx.core.git.for_project(base);
    let original = read_baseline(&git, &started_at, &path, &id).await?;
    Ok(ok(
        json!({ "original": original, "modified": working.unwrap_or_default(), "source": "git" }),
    ))
}

async fn read_baseline(
    git: &mainframe_git::GitService,
    started_at: &str,
    path: &str,
    chat_id: &str,
) -> Result<String, ApiError> {
    let report = |err: mainframe_git::GitServiceError| {
        tracing::error!(chat_id, error = %err, "Failed to read session diff baseline");
        ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
    };
    let commit = match git.last_commit_before(started_at).await {
        Ok(Some(commit)) => commit,
        Ok(None) => return Ok(String::new()),
        Err(err) if crate::routes::git::is_not_git_repo_err(&err) => return Ok(String::new()),
        Err(err) => return Err(report(err)),
    };
    git.show_if_present(&commit, path)
        .await
        .map(|text| text.unwrap_or_default())
        .map_err(report)
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{id}/session-files", get(session_files))
        .route("/api/chats/{id}/session-diff", get(session_diff))
}

#[cfg(test)]
#[path = "session_changes_tests.rs"]
mod tests;
