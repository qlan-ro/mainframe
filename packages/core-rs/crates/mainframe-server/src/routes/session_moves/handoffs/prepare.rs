//! Makes an accepted chat ready to send: its state at this moment, as far as
//! its owner agreed to it. From then on it rests until the offer ends, so the
//! recipient's copy can't fall behind.

use super::super::source as checkout;
use super::kept::{self, forget_file, keep_files, kept};
use super::outgoing::{live_remote, row};
use super::terms::{Agreed, Held, HoldUp, Travelling, Unseen, capture, capture_reviewed, held};
use super::*;
use crate::{respond::ok, routes::body::RequestJson};
use mainframe_chat::chat_manager::MoveGuard as Guard;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Prepare {
    offer_id: String,
    /// What the owner looked through and confirmed since the offer.
    check: Option<checkout::Check>,
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
enum Prepared {
    Ready,
    Blocked {
        by: HoldUp,
        code: Option<&'static str>,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        unseen: Option<Unseen>,
    },
}

impl Prepared {
    /// A failure of this worker is an error. Anything else is the owner's to settle.
    fn blocked(Held { by, error }: Held) -> Result<Self, ApiError> {
        let code = match &error {
            ApiError::Internal { .. } => return Err(error),
            ApiError::Refused { code, .. } => Some(*code),
            _ => None,
        };
        Ok(Self::Blocked {
            by,
            code,
            message: error.to_string(),
            unseen: None,
        })
    }
}

/// Repeats safely: a chat that is ready stays as it was prepared.
pub(super) async fn prepare(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
    body: RequestJson<Prepare>,
) -> Result<Response, ApiError> {
    let Prepare { offer_id, check } = body.0?;
    arriving::cloud(&services)?;
    if is_ready(&ctx, &id, &offer_id).await? {
        return Ok(ok(Prepared::Ready));
    }
    let answer = match attempt(&ctx, &services, &id, &offer_id, check).await {
        Ok(answer) => answer,
        Err(held) => Prepared::blocked(held)?,
    };
    Ok(ok(answer))
}

fn ended() -> ApiError {
    conflict("This worker keeps nothing for that offer.")
}

/// The open offer `offer`, whose chat still exists.
async fn open_row(ctx: &AppCtx, id: &str, offer: &str) -> Result<(String, Outgoing), ApiError> {
    let (source, row) = row(ctx, id).await?;
    let row = row.filter(|row| !row.chat_deleted && row.offer_id.as_deref() == Some(offer));
    Ok((source, row.ok_or_else(ended)?))
}

/// Also ends a session that would not stop when the chat was prepared.
async fn is_ready(ctx: &AppCtx, id: &str, offer: &str) -> Result<bool, ApiError> {
    let (source, row) = open_row(ctx, id, offer).await?;
    let file = tokio::fs::try_exists(kept(ctx, &source)).await;
    if !row.prepared || !file.map_err(parcel::io)? {
        return Ok(false);
    }
    let manager = &ctx.chat.chat_manager;
    if manager.session_is_spawned(id) {
        let guard = manager.lock_moved_source(id).await;
        manager.stop_resting_source(id, &guard).await;
    }
    Ok(true)
}

/// The chat's lock, or what it is busy with.
async fn rest(ctx: &AppCtx, id: &str) -> Result<Guard, Held> {
    checkout::lock(ctx, id).await.map_err(|error| {
        let blocker = ctx.chat.chat_manager.move_blocker(id).ok().flatten();
        let error = blocker.map_or(error, conflict);
        held(HoldUp::Busy)(error)
    })
}

async fn attempt(
    ctx: &Arc<AppCtx>,
    services: &Services,
    id: &str,
    offer: &str,
    check: Option<checkout::Check>,
) -> Result<Prepared, Held> {
    // Asked first, so a running turn costs no trip to the Git remote.
    drop(rest(ctx, id).await?);
    let advert = match &check {
        Some(_) => None,
        None => Some(live_remote(ctx, services, id).await?),
    };
    let guard = rest(ctx, id).await?;
    let other = held(HoldUp::Other);
    let (_, row) = open_row(ctx, id, offer).await.map_err(&other)?;
    let found = match (check, advert) {
        (Some(check), _) => capture_reviewed(ctx, id, &check).await?,
        (None, Some(advert)) => capture(ctx, id, &advert, None, Some(&Agreed::of(&row))).await?,
        (None, None) => return Err(other(ended())),
    };
    if !found.unseen.is_empty() {
        return Ok(Prepared::Blocked {
            by: HoldUp::Review,
            code: None,
            message: "Something came up that you haven’t seen.".into(),
            unseen: Some(found.unseen),
        });
    }
    settle(ctx, id, offer, found, guard).await.map_err(other)?;
    Ok(Prepared::Ready)
}

/// Its own task, so a client that goes away can't leave a resting chat's session running.
async fn settle(
    ctx: &Arc<AppCtx>,
    id: &str,
    offer: &str,
    found: Travelling,
    guard: Guard,
) -> Result<(), ApiError> {
    let (ctx, id, offer) = (Arc::clone(ctx), id.to_owned(), offer.to_owned());
    let settled = tokio::spawn(async move {
        let _files = kept::lock(&ctx).await;
        let (source, _) = open_row(&ctx, &id, &offer).await?;
        let files = found.prepared.payload;
        keep_files(&ctx, &source, &found.parcel, &files).await?;
        let (chat, agreed) = (id.clone(), found.agreeing.to_json()?);
        let print = files.manifest.fingerprint;
        let write = move |db: &DatabaseManager| {
            store::prepare(db.connection(), &chat, &offer, &print, &agreed)
        };
        if !ctx.core.db.call(write).await? {
            forget_file(&kept(&ctx, &source)).await;
            return Err(ended());
        }
        let manager = &ctx.chat.chat_manager;
        manager.stop_resting_source(&id, &guard).await;
        drop(guard);
        manager.emit_chat_updated(&id);
        Ok(())
    });
    settled.await.unwrap_or_else(|error| {
        tracing::error!(%error, "preparing a hand-off stopped");
        Err(conflict("Couldn’t prepare this session. Try again."))
    })
}
