//! The source of a hand-off: review, keep what was reviewed, and let go.

use super::super::source as checkout;
use super::kept::{self, forget_file, keep_files, kept};
use super::parcel::{Parcel, Remote};
use super::*;
use crate::routes::branch_sources::end_shares;
use crate::{respond::ok, routes::body::RequestJson};
use mainframe_db::session_moves::SourceMove;
use mainframe_git::{advertise_remote, fetch_destination, prepare_continuation, source_remote};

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
    conflict("This chat is already offered to someone. Take it back first.")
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
    let offer_id = row.and_then(|row| row.offer_id);
    Ok(ok(Source {
        source_id,
        offer_id,
    }))
}

pub(super) async fn source(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    require_chat(&ctx, &id)?;
    answer(&ctx, &id).await
}

/// The conversation as the recipient will read it, with what Git needs beside it.
async fn pack(ctx: &AppCtx, id: &str) -> Result<Parcel, ApiError> {
    let said = conversation::load(ctx, id).await?;
    let (path, _) = checkout::source(ctx, id, None).await?;
    // A remote that can't be cloned elsewhere still leaves the recipient their own copy.
    let remote = source_remote(&path).await.ok().flatten();
    Ok(Parcel {
        title: said.title,
        adapter_id: said.adapter_id,
        branch: None,
        remote: remote.map(|found| Remote {
            name: found.name,
            url: found.address.as_str().to_owned(),
        }),
        rows: said.rows,
    })
}

/// Compares the checkout with what the Git remote has now: the recipient's worker
/// cannot be asked before they accept.
pub(super) async fn review(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    // Without it the offer could be accepted, but never sent.
    arriving::cloud(&services)?;
    let (path, _) = checkout::source(&ctx, &id, None).await?;
    fetch_destination(&path, &services.network)
        .await
        .map_err(git_error)?;
    let advert = advertise_remote(&path, &services.network)
        .await
        .map_err(git_error)?;
    if advert.tips.is_empty() {
        return Err(conflict(
            "This project has no branch on a Git remote. Push it to one first, then hand off again.",
        ));
    }
    let _guard = checkout::lock(&ctx, &id).await?;
    let parcel = pack(&ctx, &id).await?;
    let scheduled = scheduled::of(&ctx, &id).await;
    let (path, updated_at) = checkout::source(&ctx, &id, None).await?;
    let prepared = prepare_continuation(&path, &advert)
        .await
        .map_err(git_error)?;
    parcel.check_size(&prepared.payload)?;
    let losses = bot_exchanges::losses(&bot_exchanges::read(&ctx, &id).await?);
    let chat = id.clone();
    let shared = ctx
        .core
        .db
        .call(move |db| mainframe_db::branch_sources::active(db.connection(), &chat))
        .await?;
    Ok(ok(serde_json::json!({
        "git": prepared.review,
        "updatedAt": updated_at,
        "shared": shared,
        "losses": losses,
        "scheduled": scheduled,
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

/// Keeps exactly what was reviewed. Later work on the chat does not travel.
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
    let mut parcel = pack(&ctx, &id).await?;
    let prepared = checkout::capture(&ctx, &id, &body.check).await?;
    parcel.branch = prepared.review.branch;
    let files = prepared.payload;
    parcel.check_size(&files)?;
    let (source_id, _) = row(&ctx, &id).await?;
    let _files = kept::lock(&ctx).await;
    keep_files(&ctx, &source_id, &parcel, &files).await?;
    let record = Outgoing {
        chat_id: id.clone(),
        project_id: body.project_id,
        owner_id: body.owner_id,
        recipient_id: body.recipient_id,
        fingerprint: files.manifest.fingerprint.clone(),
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
            "This worker keeps nothing for that offer. Review the chat again.",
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
    let released = ctx
        .core
        .db
        .call(move |db| store::release(db.connection(), &id, offer.as_deref()))
        .await?;
    if released {
        forget_file(&kept(&ctx, &source)).await;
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
    let guard = checkout::lock(&ctx, &id).await?;
    let (source, row) = row(&ctx, &id).await?;
    let row = row
        .filter(|row| row.offer_id.as_deref() == Some(offer.as_str()))
        .ok_or_else(|| conflict("This chat isn’t part of that hand-off."))?;
    end_shares(&ctx, services.cloud.as_ref(), &id).await?;
    let link = SourceMove {
        move_id: offer,
        worker_id: format!("{MEMBER}{}", row.recipient_id),
        project_id: row.project_id,
        fingerprint: row.fingerprint,
    };
    let (record, chat) = (link.clone(), id.clone());
    checkout::settle(ctx.clone(), id, guard, move |db| {
        store::complete(db.connection(), &chat, &record)
    })
    .await?;
    forget_file(&kept(&ctx, &source)).await;
    Ok(ok(link))
}
