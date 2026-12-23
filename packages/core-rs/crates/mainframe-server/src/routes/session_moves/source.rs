use super::*;
use crate::{respond::ok, routes::body::RequestJson};
use axum::{
    extract::{Path, State},
    response::Response,
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use mainframe_db::session_moves::{self, SourceMove};
use mainframe_git::{DestinationAdvert, prepare_continuation, recheck_source};
use serde_json::json;
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Check {
    advert: DestinationAdvert,
    fingerprint: String,
    updated_at: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Commit {
    check: Check,
    link: SourceMove,
}

async fn load(ctx: &AppCtx, id: &str) -> Result<Option<SourceMove>, ApiError> {
    let id = id.to_owned();
    Ok(ctx
        .core
        .db
        .call(move |db| session_moves::get(db.connection(), &id))
        .await?)
}

pub(super) async fn status(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    ctx.chat
        .chat_manager
        .get_chat(&id)
        .ok_or_else(ApiError::chat_not_found)?;
    Ok(ok(load(&ctx, &id).await?))
}

pub(super) async fn resolve(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Receipt>,
) -> Result<Response, ApiError> {
    let receipt = body.0?;
    receipt.check()?;
    ctx.chat
        .chat_manager
        .get_chat(&id)
        .ok_or_else(ApiError::chat_not_found)?;
    let link = ctx
        .core
        .db
        .call(move |db| session_moves::resolve(db.connection(), &id, &receipt.move_id))
        .await?;
    Ok(ok(link))
}

async fn source(
    ctx: &AppCtx,
    id: &str,
    expected: Option<&str>,
) -> Result<(PathBuf, String), ApiError> {
    let manager = &ctx.chat.chat_manager;
    let chat = manager.get_chat(id).ok_or_else(ApiError::chat_not_found)?;
    if let Some(reason) = eligible::refusal(&ctx.core.db, &chat).await? {
        return Err(conflict(reason));
    }
    if expected.is_some_and(|stamp| stamp != chat.updated_at) {
        return Err(conflict("The conversation changed. Review it again."));
    }
    let root = manager
        .get_effective_path(id)
        .ok_or_else(|| conflict("The session folder is unavailable."))?;
    Ok((PathBuf::from(root), chat.updated_at))
}

pub(super) async fn review(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<DestinationAdvert>,
) -> Result<Response, ApiError> {
    let advert = body.0?;
    let _guard = ctx
        .chat
        .chat_manager
        .lock_idle_for_move(&id)
        .await
        .map_err(|e| conflict(&e.to_string()))?;
    let (path, updated_at) = source(&ctx, &id, None).await?;
    let prepared = prepare_continuation(&path, &advert)
        .await
        .map_err(git_error)?;
    Ok(ok(json!({"git":prepared.review,"updatedAt":updated_at})))
}

pub(super) async fn export(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Check>,
) -> Result<Response, ApiError> {
    let check = body.0?;
    let _guard = ctx
        .chat
        .chat_manager
        .lock_idle_for_move(&id)
        .await
        .map_err(|e| conflict(&e.to_string()))?;
    let (path, _) = source(&ctx, &id, Some(&check.updated_at)).await?;
    let prepared = prepare_continuation(&path, &check.advert)
        .await
        .map_err(git_error)?;
    let payload = prepared.payload;
    if payload.manifest.fingerprint != check.fingerprint {
        return Err(conflict("The checkout changed. Review it again."));
    }
    Ok(ok(
        json!({"manifest":payload.manifest,"bundle":STANDARD.encode(payload.bundle)}),
    ))
}

pub(super) async fn commit(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Commit>,
) -> Result<Response, ApiError> {
    let Commit { check, link } = body.0?;
    Receipt {
        move_id: link.move_id.clone(),
        fingerprint: link.fingerprint.clone(),
    }
    .check()?;
    if check.fingerprint != link.fingerprint
        || [&link.worker_id, &link.project_id]
            .into_iter()
            .any(|v| v.trim().is_empty() || v.len() > 256 || v.chars().any(char::is_control))
    {
        return Err(invalid("Check the destination and review the move again."));
    }
    if let Some(existing) = load(&ctx, &id).await? {
        if existing == link {
            return Ok(ok(existing));
        }
        return Err(conflict("This conversation moved elsewhere."));
    }
    let _guard = ctx
        .chat
        .chat_manager
        .lock_idle_for_move(&id)
        .await
        .map_err(|e| conflict(&e.to_string()))?;
    let (root, _) = source(&ctx, &id, Some(&check.updated_at)).await?;
    recheck_source(&root, &check.advert, &link.fingerprint)
        .await
        .map_err(git_error)?;
    let record = link.clone();
    let chat = id.clone();
    ctx.core
        .db
        .call(move |db| session_moves::commit(db.connection(), &chat, &record))
        .await
        .map_err(|e| match e {
            mainframe_db::DbError::Invalid(reason) => conflict(&reason),
            other => ApiError::from(other),
        })?;
    drop(_guard);
    ctx.chat.chat_manager.emit_chat_updated(&id);
    Ok(ok(link))
}
