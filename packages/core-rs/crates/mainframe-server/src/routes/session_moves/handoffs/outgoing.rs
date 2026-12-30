//! The source of a hand-off: review, note what its owner agreed to, and let go.

use super::super::source as checkout;
use super::kept::{forget_file, kept};
use super::terms::{Agreed, Held, HoldUp, capture, capture_reviewed, held};
use super::*;
use crate::routes::branch_sources::end_shares;
use crate::{respond::ok, routes::body::RequestJson};
use mainframe_db::session_moves::SourceMove;
use mainframe_git::{advertise_remote, fetch_destination};

/// The link of a chat that went to a member names them in place of a worker.
const MEMBER: &str = "member:";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct NewOffer {
    check: checkout::Check,
    project_id: String,
    owner_id: String,
    recipient_id: String,
}

/// Absent, a chat with an open offer keeps back what its owner chose before.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Choice {
    leave_out: Option<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Named {
    offer_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Ended {
    offer_id: Option<String>,
}

fn offered() -> ApiError {
    conflict("This session is already offered to someone. Take it back first.")
}

/// A chat offered to a member cannot also move to another worker.
pub(in crate::routes::session_moves) async fn refuse_offered(
    ctx: &AppCtx,
    chat: &str,
) -> Result<(), ApiError> {
    match row(ctx, chat).await? {
        (_, Some(row)) if row.offer_id.is_some() => Err(offered()),
        _ => Ok(()),
    }
}

/// The chat's name in Cloud, and the offer this worker keeps files for.
pub(super) async fn row(ctx: &AppCtx, chat: &str) -> Result<(String, Option<Outgoing>), ApiError> {
    let chat = chat.to_owned();
    let read = move |db: &DatabaseManager| {
        Ok((
            source_id(db, &chat)?,
            store::of_chat(db.connection(), &chat)?,
        ))
    };
    Ok(ctx.core.db.call(read).await?)
}

fn require_chat(ctx: &AppCtx, chat: &str) -> Result<(), ApiError> {
    let found = ctx.chat.chat_manager.get_chat(chat);
    found.map(|_| ()).ok_or_else(ApiError::chat_not_found)
}

async fn answer(ctx: &AppCtx, chat: &str) -> Result<Response, ApiError> {
    let (source_id, row) = row(ctx, chat).await?;
    let prepared = row.as_ref().is_some_and(|row| row.prepared);
    let offer_id = row.and_then(|row| row.offer_id);
    Ok(ok(Source {
        source_id,
        offer_id,
        prepared,
    }))
}

pub(super) async fn source(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    require_chat(&ctx, &id)?;
    answer(&ctx, &id).await
}

/// What the project's Git remote has now: the recipient's worker can't be asked.
pub(super) async fn live_remote(
    ctx: &AppCtx,
    services: &Services,
    id: &str,
) -> Result<DestinationAdvert, Held> {
    let source = checkout::source(ctx, id, None).await;
    let (path, _) = source.map_err(held(HoldUp::Other))?;
    fetch_destination(&path, &services.network).await?;
    let advert = advertise_remote(&path, &services.network).await?;
    if advert.tips.is_empty() {
        return Err(held(HoldUp::Git)(conflict(
            "This project has no branch on a Git remote. Push it to one first, then hand off again.",
        )));
    }
    Ok(advert)
}

/// What would go along now. For a chat with an open offer it also says what is
/// new since its owner agreed.
pub(super) async fn review(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
    body: RequestJson<Choice>,
) -> Result<Response, ApiError> {
    // Without it the offer could be accepted, but never sent.
    arriving::cloud(&services)?;
    let Choice { leave_out } = body.0?;
    check_left_out(leave_out.as_deref().unwrap_or_default())?;
    let advert = live_remote(&ctx, &services, &id).await;
    let advert = advert.map_err(|held| held.error)?;
    let _guard = checkout::lock(&ctx, &id).await?;
    let (_, open) = row(&ctx, &id).await?;
    let agreed = open.filter(|row| row.offer_id.is_some());
    let agreed = agreed.as_ref().map(Agreed::of);
    let found = capture(&ctx, &id, &advert, leave_out.as_deref(), agreed.as_ref()).await;
    let found = found.map_err(|held| held.error)?;
    let chat = id.clone();
    let shared = ctx
        .core
        .db
        .call(move |db| mainframe_db::branch_sources::active(db.connection(), &chat))
        .await?;
    Ok(ok(serde_json::json!({
        "git": found.prepared.review,
        "updatedAt": found.updated_at,
        "shared": shared,
        "losses": found.losses,
        "scheduled": found.scheduled,
        "unseen": found.unseen,
        "advert": advert,
    })))
}

fn check_members(body: &NewOffer) -> Result<(), ApiError> {
    let bad = |id: &String| id.is_empty() || id.len() > 128 || id.chars().any(char::is_control);
    if [&body.project_id, &body.owner_id, &body.recipient_id]
        .into_iter()
        .any(bad)
        || body.owner_id == body.recipient_id
    {
        return Err(invalid("Choose another member of this project."));
    }
    Ok(())
}

/// Notes what the owner reviewed. The chat itself is read again once the recipient accepts.
pub(super) async fn offer(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
    body: RequestJson<NewOffer>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    arriving::cloud(&services)?;
    check_members(&body)?;
    let _guard = checkout::lock(&ctx, &id).await?;
    refuse_offered(&ctx, &id).await?;
    let found = capture_reviewed(&ctx, &id, &body.check).await;
    let found = found.map_err(|held| held.error)?;
    let record = Outgoing {
        chat_id: id.clone(),
        project_id: body.project_id,
        owner_id: body.owner_id,
        recipient_id: body.recipient_id,
        fingerprint: found.prepared.payload.manifest.fingerprint,
        agreed: Some(found.agreeing.to_json()?),
        prepared: false,
        offer_id: None,
        chat_deleted: false,
    };
    let kept = ctx
        .core
        .db
        .call(move |db| store::keep(db.connection(), &record))
        .await?;
    if !kept {
        return Err(offered());
    }
    answer(&ctx, &id).await
}

pub(super) async fn sent(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Named>,
) -> Result<Response, ApiError> {
    let offer = body.0?.offer_id;
    check_move_id(&offer)?;
    let chat = id.clone();
    let tied = ctx
        .core
        .db
        .call(move |db| store::sent(db.connection(), &chat, &offer))
        .await?;
    if !tied {
        return Err(conflict(
            "This worker keeps nothing for that offer. Review the session again.",
        ));
    }
    answer(&ctx, &id).await
}

pub(super) async fn release(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Ended>,
) -> Result<Response, ApiError> {
    let offer = body.0?.offer_id;
    let (source, _) = row(&ctx, &id).await?;
    let chat = id.clone();
    let released = ctx
        .core
        .db
        .call(move |db| store::release(db.connection(), &chat, offer.as_deref()))
        .await?;
    if released {
        forget_file(&kept(&ctx, &source)).await;
        ctx.chat.chat_manager.emit_chat_updated(&id);
    }
    Ok(ok(released))
}

/// Cloud says the recipient has the chat: the original becomes read-only.
pub(super) async fn complete(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
    body: RequestJson<Named>,
) -> Result<Response, ApiError> {
    let offer = body.0?.offer_id;
    let moved = checkout::load(&ctx, &id).await?;
    if let Some(link) = moved.filter(|link| link.move_id == offer) {
        checkout::stop_moved(&ctx, &id).await;
        return Ok(ok(link));
    }
    // A chat that already rests was idle then, and an undelivered result can't end its rest.
    let guard = match row(&ctx, &id).await?.1 {
        Some(row) if row.prepared => ctx.chat.chat_manager.lock_moved_source(&id).await,
        _ => checkout::lock(&ctx, &id).await?,
    };
    let (source, row) = row(&ctx, &id).await?;
    let row = row
        .filter(|row| row.offer_id.as_deref() == Some(offer.as_str()))
        .ok_or_else(|| conflict("This session isn’t part of that hand-off."))?;
    end_shares(&ctx, services.cloud.as_ref(), &id).await?;
    let left_out = Agreed::of(&row).left_out().to_vec();
    let link = SourceMove {
        move_id: offer,
        worker_id: format!("{MEMBER}{}", row.recipient_id),
        project_id: row.project_id,
        fingerprint: row.fingerprint,
        left_out,
    };
    let (record, chat) = (link.clone(), id.clone());
    checkout::settle(ctx.clone(), id, guard, move |db| {
        store::complete(db.connection(), &chat, &record)
    })
    .await?;
    forget_file(&kept(&ctx, &source)).await;
    Ok(ok(link))
}
