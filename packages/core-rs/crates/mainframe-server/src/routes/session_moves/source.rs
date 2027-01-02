use super::*;
use crate::{
    respond::ok,
    routes::{body::RequestJson, branch_sources::end_shares},
};
use axum::{
    extract::{Path, State},
    response::Response,
};
use mainframe_chat::chat_manager::MoveGuard;
use mainframe_db::session_moves::{self, SourceMove};
use mainframe_db::{DatabaseManager, DbError};
use mainframe_git::{
    ContinuationPayload, DestinationAdvert, PreparedContinuation, prepare_continuation,
    recheck_source,
};
use mainframe_types::moved_state::MovedSettings;
use serde_json::json;
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Check {
    pub(super) advert: DestinationAdvert,
    pub(super) fingerprint: String,
    pub(super) updated_at: String,
    /// What the review's own `leaveOut` was.
    #[serde(default)]
    pub(super) leave_out: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Review {
    #[serde(flatten)]
    advert: DestinationAdvert,
    /// New files to keep here, by their exact path in the checkout.
    #[serde(default)]
    leave_out: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Commit {
    check: Check,
    link: SourceMove,
    /// The settings the destination was told. They must still be the chat's own.
    settings: Option<MovedSettings>,
}

pub(super) async fn load(ctx: &AppCtx, id: &str) -> Result<Option<SourceMove>, ApiError> {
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

pub(super) async fn source(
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
        return Err(conflict("The session changed. Review it again."));
    }
    let root = manager
        .get_effective_path(id)
        .ok_or_else(|| conflict("The session folder is unavailable."))?;
    Ok((PathBuf::from(root), chat.updated_at))
}

pub(super) async fn review(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Review>,
) -> Result<Response, ApiError> {
    let Review { advert, leave_out } = body.0?;
    check_left_out(&leave_out)?;
    let _guard = lock(&ctx, &id).await?;
    // Loading history can update the chat, so its stamp is read afterwards.
    source(&ctx, &id, None).await?;
    let messages = ctx
        .chat
        .chat_manager
        .try_get_messages(&id, false)
        .await
        .map_err(|_| ApiError::Unavailable("Couldn’t read this session. Try again.".into()))?;
    let scheduled = scheduled::of(&ctx, &id).await;
    let (path, updated_at) = source(&ctx, &id, None).await?;
    let prepared = prepare_continuation(&path, &advert, &leave_out)
        .await
        .map_err(git_error)?;
    let losses = attachments::losses(&messages, &bot_exchanges::read(&ctx, &id).await?);
    let shared = ctx
        .core
        .db
        .call(move |db| mainframe_db::branch_sources::active(db.connection(), &id))
        .await?;
    Ok(ok(json!({
        "git": prepared.review,
        "updatedAt": updated_at,
        "shared": shared,
        "losses": losses,
        "scheduled": scheduled,
    })))
}

/// Holds the chat still. Fails while its agent works.
pub(super) async fn lock(ctx: &AppCtx, id: &str) -> Result<MoveGuard, ApiError> {
    let locked = ctx.chat.chat_manager.lock_idle_for_move(id).await;
    locked.map_err(|e| conflict(&e.to_string()))
}

/// Captures the reviewed checkout again, refusing one that changed since.
pub(super) async fn prepare(
    ctx: &AppCtx,
    id: &str,
    check: &Check,
) -> Result<ContinuationPayload, ApiError> {
    let _guard = lock(ctx, id).await?;
    Ok(capture(ctx, id, check).await?.payload)
}

/// [`prepare`] for a caller that holds the lock.
pub(super) async fn capture(
    ctx: &AppCtx,
    id: &str,
    check: &Check,
) -> Result<PreparedContinuation, ApiError> {
    check_left_out(&check.leave_out)?;
    let (path, _) = source(ctx, id, Some(&check.updated_at)).await?;
    let prepared = prepare_continuation(&path, &check.advert, &check.leave_out)
        .await
        .map_err(git_error)?;
    if prepared.payload.manifest.fingerprint != check.fingerprint {
        return Err(conflict("The checkout changed. Review it again."));
    }
    Ok(prepared)
}

fn check_link(check: &Check, link: &SourceMove) -> Result<(), ApiError> {
    check_left_out(&check.leave_out)?;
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
    let Commit {
        check,
        mut link,
        settings,
    } = body.0?;
    check_link(&check, &link)?;
    link.left_out.clone_from(&check.leave_out);
    if let Some(existing) = load(&ctx, &id).await? {
        if existing == link {
            stop_moved(&ctx, &id).await;
            return Ok(ok(existing));
        }
        return Err(conflict("This session moved elsewhere."));
    }
    let guard = lock(&ctx, &id).await?;
    handoffs::refuse_offered(&ctx, &id).await?;
    let (root, _) = source(&ctx, &id, Some(&check.updated_at)).await?;
    recheck_source(&root, &check.advert, &check.leave_out, &link.fingerprint)
        .await
        .map_err(git_error)?;
    let (record, chat, told) = (link.clone(), id.clone(), settings.clone());
    let cancelled = move |db: &DatabaseManager| {
        state::unchanged(db, &chat, told.as_ref())?;
        session_moves::is_cancelled(db.connection(), &chat, &record.move_id)
    };
    if !ctx.core.db.call(cancelled).await.map_err(refused)? {
        end_shares(&ctx, services.cloud.as_ref(), &id).await?;
    }
    let (record, chat) = (link.clone(), id.clone());
    settle(ctx, id, guard, move |db| {
        state::unchanged(db, &chat, settings.as_ref())?;
        session_moves::commit(db.connection(), &chat, &record)
    })
    .await
    .map_err(refused)?;
    Ok(ok(link))
}

fn refused(error: DbError) -> ApiError {
    match error {
        DbError::Invalid(reason) => conflict(&reason),
        other => other.into(),
    }
}

/// Records with `commit` that the chat moved and ends its provider session,
/// all while `guard` holds the chat still. Its own task, so a client that goes
/// away can't leave the session of a moved chat running.
pub(super) async fn settle(
    ctx: Arc<AppCtx>,
    id: String,
    guard: MoveGuard,
    commit: impl FnOnce(&DatabaseManager) -> Result<(), DbError> + Send + 'static,
) -> Result<(), DbError> {
    let settled = tokio::spawn(async move {
        ctx.core.db.call(commit).await?;
        let manager = &ctx.chat.chat_manager;
        manager.stop_moved_source(&id, &guard).await;
        drop(guard);
        manager.emit_chat_updated(&id);
        Ok(())
    });
    settled.await.unwrap_or_else(|error| {
        tracing::error!(%error, "committing a move stopped");
        Err(DbError::Invalid(
            "Couldn’t finish the move. Try again.".into(),
        ))
    })
}

/// Ends what still runs in a chat that moved earlier.
pub(super) async fn stop_moved(ctx: &AppCtx, id: &str) {
    let manager = &ctx.chat.chat_manager;
    let guard = manager.lock_moved_source(id).await;
    manager.stop_moved_source(id, &guard).await;
}
