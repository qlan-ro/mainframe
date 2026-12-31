use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post};
use serde::Deserialize;

use mainframe_services::workspace::ScopeError;
use mainframe_types::context::{MentionKind, MentionSource, SessionMention};
use mainframe_types::time::now_iso8601;

use crate::ctx::AppCtx;
use crate::fs_utils::path_resolve;
use crate::path_utils::resolve_readable_path;
use crate::respond::{ApiError, fail, ok};
use crate::routes::body::parse_body;

async fn context(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let chat = ctx.require_chat(&id).await?;
    let cm = &ctx.chat.chat_manager;
    if let Some(folder) = chat.directory_override().filter(|_| chat.no_project) {
        let mut context = cm.get_session_context(&id, folder).await?;
        let mentions = context.mentions.iter_mut().filter_map(|m| m.path.as_mut());
        let memory = context.project_files.iter_mut().map(|file| &mut file.path);
        for path in mentions.chain(memory).chain(&mut context.modified_files) {
            *path = path_resolve(folder, path);
        }
        return Ok(ok(context));
    }
    // The path only shortens names here, so a deleted folder must not hide the rest.
    let path = match ctx.resolve_scope(&chat.project_id, Some(&id)).await {
        Ok(scope) | Err(ScopeError::WorktreeMissing(scope)) => scope.path,
        Err(ScopeError::FolderMissing(path)) => path,
        Err(error) => return Err(error.into()),
    };
    Ok(ok(cm.get_session_context(&id, &path).await?))
}

/// The breakdown behind the composer's context card, fetched when the card
/// opens. `null` when the adapter reported none (Codex, or no turn since the
/// chat was loaded).
async fn context_breakdown(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    ctx.require_chat(&id).await?;
    Ok(ok(ctx.chat.chat_manager.get_context_breakdown(&id)))
}

#[derive(Deserialize)]
struct SessionFileQuery {
    path: Option<String>,
}

async fn session_file(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<SessionFileQuery>,
) -> Result<Response, ApiError> {
    let chat = ctx.require_chat(&id).await?;
    let scope = ctx.resolve_scope(&chat.project_id, Some(&id)).await?;
    let Some(file_path) = q.path.filter(|p| !p.is_empty()) else {
        return Err(ApiError::BadRequest("path query required".into()));
    };

    let Some((full_path, _)) = resolve_readable_path(&scope.path, &file_path).await else {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "Path outside project"));
    };
    ctx.core.own_files.check(&full_path).await?;
    match tokio::fs::read_to_string(&full_path).await {
        Ok(content) => Ok(ok(
            serde_json::json!({ "path": file_path, "content": content }),
        )),
        Err(err) => {
            tracing::warn!(path = %file_path, error = %err, "Failed to read session file");
            Err(ApiError::NotFound("File not found".into()))
        }
    }
}

#[derive(Deserialize)]
struct AddMentionBody {
    kind: Option<String>,
    name: Option<String>,
    path: Option<String>,
}

async fn add_mention(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let Some(b) = parse_body::<AddMentionBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    let kind = match b.kind.as_deref() {
        Some("file") => MentionKind::File,
        Some("agent") => MentionKind::Agent,
        _ => return fail(StatusCode::BAD_REQUEST, "kind must be file or agent"),
    };
    let Some(name) = b.name.filter(|n| !n.is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "name is required");
    };
    let mention = SessionMention {
        id: nanoid::nanoid!(),
        kind,
        source: MentionSource::User,
        name,
        path: b.path,
        timestamp: now_iso8601(),
    };
    {
        let cm = &ctx.chat.chat_manager;
        cm.add_mention(&id, mention.clone());
    }
    ok(mention)
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{id}/context", get(context))
        .route("/api/chats/{id}/context-breakdown", get(context_breakdown))
        .route("/api/chats/{id}/session-file", get(session_file))
        .route("/api/chats/{id}/mentions", post(add_mention))
}

#[cfg(test)]
#[path = "context_tests.rs"]
mod tests;
