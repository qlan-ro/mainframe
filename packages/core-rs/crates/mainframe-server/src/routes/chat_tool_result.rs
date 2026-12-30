//! On-demand full tool results for previews the client was sent.

use std::sync::Arc;

use axum::extract::{Path, Query, State};
use axum::response::Response;

use mainframe_types::chat::Chat;
use mainframe_types::segment::NativeSessionRecord;
use mainframe_types::transcript::TranscriptLocation;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::tool_images::SubagentQuery;

/// The full text of a tool result the client holds as a preview. `agent` names
/// the sub-agent whose transcript holds the call; without it the transcripts
/// of the chat's own sessions are read, the current one first.
pub(super) async fn tool_result(
    State(ctx): State<Arc<AppCtx>>,
    Path((id, tool_use_id)): Path<(String, String)>,
    Query(query): Query<SubagentQuery>,
) -> Result<Response, ApiError> {
    if id.is_empty()
        || !mainframe_types::ids::is_safe_identifier(&tool_use_id)
        || query
            .agent
            .as_deref()
            .is_some_and(|agent| !mainframe_types::ids::is_safe_identifier(agent))
    {
        return Err(ApiError::BadRequest("Invalid parameters".into()));
    }
    let lookup_id = id.clone();
    let chat = ctx.require_chat(&lookup_id).await?;
    if let Some(agent) = query.agent {
        return ctx
            .chat
            .chat_manager
            .get_subagent_tool_result(&id, agent, &tool_use_id)
            .await
            .map(|content| ok(serde_json::json!({ "content": content })))
            .ok_or_else(|| ApiError::NotFound("Tool result not available".into()));
    }

    // Earlier segments ran on other sessions, each with its own transcript.
    let layout = ctx
        .core
        .db
        .call(move |db| db.segments.layout(&id))
        .await
        .map_err(|error| ApiError::internal("get chat sessions", &error))?;
    let mut missing = "The session’s history file is missing";
    for native in layout.natives_newest_first() {
        let Some(path) = transcript_path(&ctx, &chat, native).await? else {
            continue;
        };
        missing = "Tool result not available";
        if let Some(adapter) = ctx.core.adapter_registry.get(&native.adapter_id)
            && let Some(content) = adapter.read_tool_result(path, tool_use_id.clone()).await
        {
            return Ok(ok(serde_json::json!({ "content": content })));
        }
    }
    Err(ApiError::NotFound(missing.into()))
}

/// Where `native`'s transcript is. A path found by looking is kept for the next
/// read, unless another chat owns the session.
async fn transcript_path(
    ctx: &AppCtx,
    chat: &Chat,
    native: &NativeSessionRecord,
) -> Result<Option<String>, ApiError> {
    if let Some(path) = &native.session_file_path {
        return Ok(Some(path.clone()));
    }
    let Some(session_id) = &native.native_session_id else {
        return Ok(None);
    };
    let project_id = chat.project_id.clone();
    let project_path = ctx
        .core
        .db
        .call(move |db| db.projects.get(&project_id))
        .await
        .map_err(|err| ApiError::internal("get project", &err))?
        .map(|project| project.path);
    let Some(cwd) = mainframe_chat::chat_cwd::chat_cwd(chat, project_path) else {
        return Ok(None);
    };
    let on_native = Chat {
        adapter_id: native.adapter_id.clone(),
        session_file_path: None,
        ..chat.clone()
    };
    let location = crate::routes::session_transcripts::locate_chat_transcript(
        ctx,
        &on_native,
        session_id.clone(),
        cwd,
    )
    .await
    .map_err(|error| ApiError::internal("get Codex home", &error))?;
    let Some(TranscriptLocation::Present(path)) = location else {
        return Ok(None);
    };
    if native.borrowed_from_chat_id.is_none() {
        let (native_ref, found) = (native.id.clone(), path.clone());
        ctx.core
            .db
            .call(move |db| db.segments.set_session_file_path(&native_ref, &found))
            .await
            .map_err(|err| ApiError::internal("persist session file path", &err))?;
    }
    Ok(Some(path))
}
