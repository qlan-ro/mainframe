//! The moves a chat's agent suggested, and the user's one decision on each.
//! Accepting records which move carries it out; it moves nothing itself.

use super::*;
use crate::{respond::ok, routes::body::RequestJson};
use axum::extract::Path;
use mainframe_db::{session_move_requests as store, session_moves};
use mainframe_types::session_move::{MoveRequest, MoveRequestStatus};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Accept {
    move_id: String,
}

fn require_chat(ctx: &AppCtx, id: &str) -> Result<(), ApiError> {
    let chat = ctx.chat.chat_manager.get_chat(id);
    chat.map(|_| ()).ok_or_else(ApiError::chat_not_found)
}

async fn find(ctx: &AppCtx, chat: &str, id: &str) -> Result<MoveRequest, ApiError> {
    let (chat, id) = (chat.to_owned(), id.to_owned());
    ctx.core
        .db
        .call(move |db| store::find(db.connection(), &chat, &id))
        .await?
        .ok_or_else(|| ApiError::NotFound("Suggested move not found".into()))
}

fn settled(status: MoveRequestStatus) -> ApiError {
    conflict(match status {
        MoveRequestStatus::Withdrawn => "A newer message withdrew this suggestion.",
        MoveRequestStatus::Declined => "This suggestion was declined.",
        MoveRequestStatus::Accepted => "This suggestion was already accepted.",
        MoveRequestStatus::Pending => "This suggestion is still waiting. Try again.",
    })
}

pub(super) async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Path(chat): Path<String>,
) -> Result<Response, ApiError> {
    require_chat(&ctx, &chat)?;
    let rows = ctx
        .core
        .db
        .call(move |db| store::list(db.connection(), &chat))
        .await?;
    Ok(ok(rows))
}

pub(super) async fn decline(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat, id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    require_chat(&ctx, &chat)?;
    find(&ctx, &chat, &id).await?;
    let (key, request) = (chat.clone(), id.clone());
    let changed = ctx
        .core
        .db
        .call(move |db| {
            let declined = MoveRequestStatus::Declined;
            store::decide(db.connection(), &key, &request, declined)
        })
        .await?;
    let request = find(&ctx, &chat, &id).await?;
    if request.status != MoveRequestStatus::Declined {
        return Err(settled(request.status));
    }
    if changed {
        ctx.chat.chat_manager.emit_chat_updated(&chat);
    }
    Ok(ok(request))
}

pub(super) async fn accept(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat, id)): Path<(String, String)>,
    body: RequestJson<Accept>,
) -> Result<Response, ApiError> {
    let move_id = body.0?.move_id;
    check_move_id(&move_id)?;
    require_chat(&ctx, &chat)?;
    find(&ctx, &chat, &id).await?;
    let manager = &ctx.chat.chat_manager;
    // The lock every message waits on, so one of the two settles the request first.
    let guard = manager
        .lock_idle_for_move(&chat)
        .await
        .map_err(|e| conflict(&e.to_string()))?;
    let (key, request) = (chat.clone(), id.clone());
    let accepted = ctx
        .core
        .db
        .call(move |db| {
            let conn = db.connection();
            if session_moves::get(conn, &key)?.is_some_and(|link| link.move_id != move_id) {
                return Ok(None);
            }
            store::accept(conn, &key, &request, &move_id).map(Some)
        })
        .await?
        .ok_or_else(|| conflict("This session already moved."))?;
    drop(guard);
    let request = find(&ctx, &chat, &id).await?;
    if !accepted {
        return Err(settled(request.status));
    }
    manager.emit_chat_updated(&chat);
    Ok(ok(request))
}
