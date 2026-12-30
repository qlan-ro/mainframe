//! From an arrived copy to a prepared worktree, and back out again.

use super::arriving::{Received, lock, received};
use super::*;
use crate::{respond::ok, routes::body::RequestJson};
use destination::{Stage, drop_copy, place, place_copy, read, target, unprepare};
use mainframe_db::continuations::{self, Offer, Staging};
use mainframe_git::{
    ContinuationPayload, ContinuationStatus, continuation_status, fetch_destination, has_commit,
};

const NOT_HERE: &str = "This session hasn’t arrived on this worker. Get it again.";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct TakeOver {
    offer_id: String,
    adapter_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Taken {
    project_id: String,
    #[serde(flatten)]
    receipt: Receipt,
}

async fn copy_of(ctx: &AppCtx, offer: &str) -> Result<Option<Staging>, ApiError> {
    let offer = offer.to_owned();
    let find = move |db: &DatabaseManager| {
        let conn = db.connection();
        match store::destination(conn, &offer)? {
            Some((project, move_id)) => continuations::find(conn, &project, &move_id),
            None => Ok(None),
        }
    };
    Ok(ctx.core.db.call(find).await?)
}

fn receipt_of(copy: &Staging) -> Receipt {
    Receipt {
        move_id: copy.move_id.clone(),
        fingerprint: copy.fingerprint.clone(),
    }
}

/// Prepares the worktree the recipient looks through. It starts no agent.
pub(super) async fn take_over(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(project): Path<String>,
    body: RequestJson<TakeOver>,
) -> Result<Response, ApiError> {
    let TakeOver {
        offer_id,
        adapter_id,
    } = body.0?;
    check_move_id(&offer_id)?;
    let guard = lock(&ctx, &offer_id).await;
    // Its own task, so a client that goes away can't stop it halfway.
    let taken = tokio::spawn(async move {
        let _guard = guard;
        if let Some(copy) = copy_of(&ctx, &offer_id).await? {
            return finish(&ctx, copy).await;
        }
        let (received, files) = arrived(&ctx, &offer_id).await?;
        check_project(&ctx, &services, &project, &files).await?;
        let receipt = Receipt {
            move_id: offer_id.clone(),
            fingerprint: files.manifest.fingerprint.clone(),
        };
        let stage = stage(offer_id, adapter_id, received, files);
        let placed = place_copy(Arc::clone(&ctx), project.clone(), stage).await;
        let taken = Taken {
            project_id: project,
            receipt,
        };
        match placed {
            Ok(_) => Ok(taken),
            Err(error) => Err(retry_anywhere(&ctx, &taken, error).await),
        }
    });
    let taken = taken.await.unwrap_or_else(|error| {
        tracing::error!(%error, "taking a chat over stopped");
        Err(conflict("Couldn’t prepare this checkout."))
    })?;
    Ok(ok(taken))
}

fn stage(
    offer_id: String,
    adapter_id: String,
    Received { project_id, parcel }: Received,
    files: ContinuationPayload,
) -> Stage {
    Stage {
        source: None,
        // It starts under the recipient's own defaults.
        state: None,
        move_id: offer_id.clone(),
        adapter_id,
        title: parcel.title,
        rows: parcel.rows,
        manifest: files.manifest,
        branch: parcel.branch,
        task_key: parcel.task_key,
        left_out: parcel.left_out,
        // The recipient decides when their agent starts.
        next_step: None,
        offer: Some(Offer {
            id: offer_id,
            project_id,
        }),
    }
}

async fn arrived(ctx: &AppCtx, offer: &str) -> Result<(Received, ContinuationPayload), ApiError> {
    let parcel = received(ctx, offer).await?;
    let files = transfer::uploaded(ctx, offer).await?;
    parcel.zip(files).ok_or_else(|| conflict(NOT_HERE))
}

async fn check_project(
    ctx: &AppCtx,
    services: &Services,
    project: &str,
    files: &ContinuationPayload,
) -> Result<(), ApiError> {
    let root = ctx.require_project(project).await?.path;
    let root = std::path::Path::new(&root);
    fetch_destination(root, &services.network)
        .await
        .map_err(git_error)?;
    if has_commit(root, &files.manifest.base)
        .await
        .map_err(git_error)?
    {
        return Ok(());
    }
    Err(conflict(
        "This project doesn’t have the commit the session starts from. Choose the project with the same Git remote, or ask for a new hand-off.",
    ))
}

/// A copy that can't be prepared must not tie the chat to this project: what
/// arrived stays, so the recipient can try again or choose another one.
async fn retry_anywhere(ctx: &AppCtx, failed: &Taken, error: ApiError) -> ApiError {
    let receipt = failed.receipt.clone();
    if let Err(left) = unprepare(ctx, &failed.project_id, receipt).await {
        tracing::warn!(error = %left, "unfinished hand-off copy not removed");
    }
    error
}

/// Completes what an earlier try left behind and returns its receipt.
async fn finish(ctx: &AppCtx, copy: Staging) -> Result<Taken, ApiError> {
    let receipt = receipt_of(&copy);
    let taken = Taken {
        project_id: copy.project_id.clone(),
        receipt,
    };
    if copy.chat_id.is_some() {
        return Ok(taken);
    }
    let manager = &ctx.chat.chat_manager;
    let guard = manager.lock_project_folders(&copy.project_id).await;
    let destination = target(&copy);
    let state = continuation_status(&destination, &copy.fingerprint)
        .await
        .map_err(git_error)?;
    if !matches!(state, ContinuationStatus::Ready(_)) {
        let files = transfer::uploaded(ctx, &copy.move_id).await?;
        let Some(files) = files else {
            drop(guard);
            return Err(lost(ctx, copy).await?);
        };
        if let Err(error) = place(&destination, &files.manifest, Some(&files)).await {
            drop(guard);
            return Err(match is_completed(ctx, &copy).await? {
                true => error,
                false => retry_anywhere(ctx, &taken, error).await,
            });
        }
    }
    transfer::forget(ctx, &copy.move_id).await;
    Ok(taken)
}

async fn is_completed(ctx: &AppCtx, copy: &Staging) -> Result<bool, ApiError> {
    let listed = ctx.core.db.call(|db| store::incoming(db.connection()));
    let mut listed = listed.await?.into_iter();
    Ok(listed.any(|item| item.move_id == copy.move_id && item.completed))
}

/// The worktree is gone and so are the files it came from. Until the offer is
/// completed the source still has them, so the record makes room for a new copy.
async fn lost(ctx: &AppCtx, copy: Staging) -> Result<ApiError, ApiError> {
    if is_completed(ctx, &copy).await? {
        return Ok(conflict(
            "The prepared worktree is unavailable. Check the destination.",
        ));
    }
    drop_copy(ctx, &copy.project_id, receipt_of(&copy)).await?;
    Ok(conflict(NOT_HERE))
}

/// Stops a running transfer and removes what it left. A chat stays.
pub(super) async fn discard(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(offer): Path<String>,
) -> Result<Response, ApiError> {
    check_move_id(&offer)?;
    services.arrivals.stop(&offer).await;
    let _guard = lock(&ctx, &offer).await;
    services.arrivals.stop(&offer).await;
    let removed = match copy_of(&ctx, &offer).await? {
        Some(copy) => {
            let project = copy.project_id.clone();
            let receipt = receipt_of(&copy);
            let record = read(&ctx, &project, &receipt).await?;
            if record.is_some_and(|record| record.chat_id.is_some()) {
                return Err(conflict("This session is already yours."));
            }
            drop_copy(&ctx, &project, receipt).await?
        }
        None => received(&ctx, &offer).await.map_or(true, |r| r.is_some()),
    };
    transfer::forget(&ctx, &offer).await;
    Ok(ok(removed))
}
