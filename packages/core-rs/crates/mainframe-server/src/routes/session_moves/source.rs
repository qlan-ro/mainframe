use super::*;
use crate::{
    respond::ok,
    routes::{body::RequestJson, branch_sources::end_shares},
};
use axum::{
    extract::{Path, State},
    response::Response,
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use mainframe_db::session_moves::{self, SourceMove};
use mainframe_git::{
    ContinuationPayload, DestinationAdvert, prepare_continuation, recheck_source, source_remote,
};
use mainframe_types::chat::ChatStatus;
use serde_json::json;
use std::path::PathBuf;

/// What a client that predates the streamed bundle can carry inside JSON.
const INLINE_BUNDLE_BYTES: u64 = 16 * 1024 * 1024;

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

async fn check_source_links(ctx: &AppCtx, id: &str) -> Result<(), ApiError> {
    if load(ctx, id).await?.is_some() {
        return Err(conflict("This session already moved."));
    }
    let key = id.to_owned();
    let bot = ctx
        .core
        .db
        .call(move |db| {
            Ok(db.project_bots.turn_instructions(&key)?.is_some()
                || mainframe_db::shared_bots::turn_instructions(db.connection(), &key)?.is_some())
        })
        .await?;
    if bot {
        return Err(conflict("Bot conversations stay on their worker."));
    }
    Ok(())
}

pub(super) async fn source(
    ctx: &AppCtx,
    id: &str,
    expected: Option<&str>,
) -> Result<(PathBuf, String), ApiError> {
    let manager = &ctx.chat.chat_manager;
    let chat = manager.get_chat(id).ok_or_else(ApiError::chat_not_found)?;
    if chat.no_project
        || chat.temporary
        || chat.automation_run_id.is_some()
        || chat.status == ChatStatus::Archived
    {
        return Err(conflict("Only a private coding session can move."));
    }
    if chat
        .orchestration
        .delegation
        .is_some_and(|task| !task.status.is_terminal())
    {
        return Err(conflict(
            "This delegated task hasn’t finished. Move its session once it has.",
        ));
    }
    if chat
        .input_folders
        .as_ref()
        .is_some_and(|inputs| !inputs.is_empty())
    {
        return Err(conflict(
            "Sessions with additional folders cannot move yet. Start a new session on the other worker instead.",
        ));
    }
    if expected.is_some_and(|stamp| stamp != chat.updated_at) {
        return Err(conflict("The conversation changed. Review it again."));
    }
    check_source_links(ctx, id).await?;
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
    let shared = ctx
        .core
        .db
        .call(move |db| mainframe_db::branch_sources::active(db.connection(), &id))
        .await?;
    Ok(ok(
        json!({"git":prepared.review,"updatedAt":updated_at,"shared":shared}),
    ))
}

/// Where another worker could clone this session's project from.
pub(super) async fn remote(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let (path, _) = source(&ctx, &id, None).await?;
    let answer = match source_remote(&path).await {
        Ok(Some(found)) => {
            json!({"remote":{"name":found.name,"url":found.address.as_str()},"reason":null})
        }
        Ok(None) => json!({"remote":null,"reason":"This project has no Git remote to clone from."}),
        Err(error @ ContinuationError::UnsupportedRemote(_)) => {
            json!({"remote":null,"reason":error.to_string()})
        }
        Err(error) => return Err(git_error(error)),
    };
    Ok(ok(answer))
}

/// Captures the reviewed checkout again, refusing one that changed since.
pub(super) async fn prepare(
    ctx: &AppCtx,
    id: &str,
    check: &Check,
) -> Result<ContinuationPayload, ApiError> {
    let _guard = ctx
        .chat
        .chat_manager
        .lock_idle_for_move(id)
        .await
        .map_err(|e| conflict(&e.to_string()))?;
    let (path, _) = source(ctx, id, Some(&check.updated_at)).await?;
    let prepared = prepare_continuation(&path, &check.advert)
        .await
        .map_err(git_error)?;
    if prepared.payload.manifest.fingerprint != check.fingerprint {
        return Err(conflict("The checkout changed. Review it again."));
    }
    Ok(prepared.payload)
}

pub(super) async fn export(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Check>,
) -> Result<Response, ApiError> {
    let payload = prepare(&ctx, &id, &body.0?).await?;
    if payload.bundle.bytes() > INLINE_BUNDLE_BYTES {
        return Err(conflict(
            "This move is too large for this version of the app. Update Mainframe, then try again.",
        ));
    }
    let bundle = tokio::fs::read(payload.bundle.path())
        .await
        .map_err(|error| git_error(error.into()))?;
    Ok(ok(
        json!({"manifest":payload.manifest,"bundle":STANDARD.encode(bundle)}),
    ))
}

fn check_link(check: &Check, link: &SourceMove) -> Result<(), ApiError> {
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
    Ok(())
}

pub(super) async fn commit(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
    body: RequestJson<Commit>,
) -> Result<Response, ApiError> {
    let Commit { check, link } = body.0?;
    check_link(&check, &link)?;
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
    let (record, chat) = (link.clone(), id.clone());
    let cancelled = ctx
        .core
        .db
        .call(move |db| session_moves::is_cancelled(db.connection(), &chat, &record.move_id))
        .await?;
    if !cancelled {
        end_shares(&ctx, services.cloud.as_ref(), &id).await?;
    }
    let (record, chat) = (link.clone(), id.clone());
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
