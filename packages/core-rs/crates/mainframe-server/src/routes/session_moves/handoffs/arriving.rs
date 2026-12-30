//! Receives a handed-over chat in the background, into the folder staging reads.

use super::parcel::{Parcel, Remote, io};
use super::*;
use crate::routes::branch_sources::{relay_device, relay_refusal};
use crate::{respond::ok, routes::body::RequestJson};
use mainframe_branch_channel::{Channel, Grant, Side};
use mainframe_db::continuations;
use mainframe_git::{load_continuation, read_continuation};
use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::path::Path as FsPath;
use std::sync::Mutex;
use tokio::task::JoinHandle;

const PARCEL: &str = "handoff.json";

struct Transfer {
    task: JoinHandle<()>,
    failed: Option<String>,
}

/// The transfers running now, and why the last one of an offer failed.
#[derive(Default)]
pub(in crate::routes::session_moves) struct Arrivals(Mutex<HashMap<String, Transfer>>);

impl Arrivals {
    fn state(&self, offer: &str) -> Option<Arrival> {
        let transfers = self.0.lock_recover();
        let transfer = transfers.get(offer)?;
        Some(match &transfer.failed {
            Some(error) => Arrival::failed(error),
            None if transfer.task.is_finished() => Arrival::failed("The transfer stopped."),
            None => Arrival::Receiving,
        })
    }

    fn settle(&self, offer: &str, failed: Option<String>) {
        let mut transfers = self.0.lock_recover();
        match failed {
            None => drop(transfers.remove(offer)),
            Some(error) => {
                if let Some(transfer) = transfers.get_mut(offer) {
                    transfer.failed = Some(error);
                }
            }
        }
    }

    /// Returns once the transfer can no longer write anything.
    pub(super) async fn stop(&self, offer: &str) {
        let running = self.0.lock_recover().remove(offer);
        if let Some(transfer) = running {
            transfer.task.abort();
            drop(transfer.task.await);
        }
    }
}

#[derive(Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum Arrival {
    Receiving,
    Failed {
        error: String,
    },
    Arrived {
        title: String,
        adapter_id: String,
        branch: Option<String>,
        remote: Option<Remote>,
        /// New files its owner left out.
        left_out: Vec<String>,
        fingerprint: String,
    },
}

impl Arrival {
    fn failed(error: &str) -> Self {
        Self::Failed {
            error: error.to_owned(),
        }
    }
}

/// What arrived for an offer, kept beside its files until the worktree is ready.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Received {
    pub(super) project_id: String,
    pub(super) parcel: Parcel,
}

pub(super) async fn received(ctx: &AppCtx, offer: &str) -> Result<Option<Received>, ApiError> {
    match tokio::fs::read(transfer::inbox(ctx).join(offer).join(PARCEL)).await {
        Ok(json) => serde_json::from_slice(&json)
            .map(Some)
            .map_err(|_| conflict("The copy on this worker is damaged. Get it again.")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(io(error)),
    }
}

/// Serialises every step of one offer on this worker.
pub(super) async fn lock(ctx: &AppCtx, offer: &str) -> tokio::sync::OwnedMutexGuard<()> {
    let key = format!("handoff:{offer}");
    ctx.chat.chat_manager.lock_project_folders(&key).await
}

pub(super) fn cloud(services: &Services) -> Result<&Cloud, ApiError> {
    services.cloud.as_ref().ok_or_else(|| {
        ApiError::Unavailable(
            "This worker needs a Mainframe Cloud connection to hand sessions over.".into(),
        )
    })
}

async fn arrived(ctx: &AppCtx, offer: &str) -> Result<Option<Arrival>, ApiError> {
    let folder = transfer::inbox(ctx).join(offer);
    if let Some(Received { parcel, .. }) = received(ctx, offer).await?
        && let Some(files) = load_continuation(&folder).await.map_err(git_error)?
    {
        return Ok(Some(Arrival::Arrived {
            title: parcel.title,
            adapter_id: parcel.adapter_id,
            branch: parcel.branch,
            remote: parcel.remote,
            left_out: parcel.left_out,
            fingerprint: files.manifest.fingerprint,
        }));
    }
    let id = offer.to_owned();
    let staged = ctx.core.db.call(move |db| {
        let conn = db.connection();
        let Some((project, move_id)) = store::destination(conn, &id)? else {
            return Ok(None);
        };
        continuations::find(conn, &project, &move_id)
    });
    Ok(staged.await?.and_then(|copy| {
        let contents = copy.contents?;
        Some(Arrival::Arrived {
            title: contents.title,
            adapter_id: contents.adapter_id,
            branch: copy.branch,
            remote: None,
            left_out: contents.left_out,
            fingerprint: copy.fingerprint,
        })
    }))
}

async fn current(
    ctx: &AppCtx,
    services: &Services,
    offer: &str,
) -> Result<Option<Arrival>, ApiError> {
    let found = arrived(ctx, offer).await?;
    Ok(found.or_else(|| services.arrivals.state(offer)))
}

pub(super) async fn status(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(offer): Path<String>,
) -> Result<Response, ApiError> {
    check_move_id(&offer)?;
    Ok(ok(current(&ctx, &services, &offer).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Receive {
    offer: AcceptedOffer,
    grant: Grant,
}

/// Answers once the stream is open, so a device nobody confirmed is reported here.
pub(super) async fn receive(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    body: RequestJson<Receive>,
) -> Result<Response, ApiError> {
    let Receive { offer, grant } = body.0?;
    check_move_id(&offer.id)?;
    offer.check(&grant.binding)?;
    let _guard = lock(&ctx, &offer.id).await;
    let known = current(&ctx, &services, &offer.id).await?;
    if let Some(known @ (Arrival::Receiving | Arrival::Arrived { .. })) = known {
        return Ok(ok(known));
    }
    let endpoint = &cloud(&services)?.endpoint;
    let device = relay_device(&ctx).await?;
    let channel = match device.connect(endpoint, &grant, Side::Viewer).await {
        Ok(channel) => channel,
        Err(error) => return relay_refusal(error),
    };
    let key = offer.id.clone();
    let mut transfers = services.arrivals.0.lock_recover();
    let task = tokio::spawn(run(Arc::clone(&ctx), Arc::clone(&services), channel, offer));
    let failed = None;
    transfers.insert(key, Transfer { task, failed });
    drop(transfers);
    Ok(ok(Arrival::Receiving))
}

async fn run(ctx: Arc<AppCtx>, services: Arc<Services>, channel: Channel, offer: AcceptedOffer) {
    let failed = match keep(&ctx, channel, &offer).await {
        Ok(()) => None,
        Err(error) => {
            tracing::warn!(offer_id = offer.id, error = %error, "receiving a hand-off stopped");
            Some(error.to_string())
        }
    };
    services.arrivals.settle(&offer.id, failed);
}

async fn keep(ctx: &AppCtx, channel: Channel, offer: &AcceptedOffer) -> Result<(), ApiError> {
    let inbox = transfer::inbox(ctx);
    transfer::remove_unused(&inbox).await;
    let folder = transfer::tempfile_in(&inbox).await.map_err(io)?;
    let stream = folder.path().join("stream");
    let file = tokio::fs::File::create(&stream).await.map_err(io)?;
    channel
        .receive_transfer(file)
        .await
        .map_err(|_| conflict("The transfer stopped. Try again."))?;
    unpack(&stream, folder.path(), &offer.project_id).await?;
    transfer::forget(ctx, &offer.id).await;
    // Blocking on purpose: stopping this task can't leave the rename behind.
    std::fs::rename(folder.path(), inbox.join(&offer.id)).map_err(io)
}

async fn unpack(stream: &FsPath, folder: &FsPath, project_id: &str) -> Result<(), ApiError> {
    let file = tokio::fs::File::open(stream).await.map_err(io)?;
    let mut input = tokio::io::BufReader::new(file);
    let parcel = Parcel::read(&mut input).await?;
    read_continuation(input, folder).await.map_err(git_error)?;
    let received = Received {
        project_id: project_id.to_owned(),
        parcel,
    };
    let json = serde_json::to_vec(&received).map_err(|_| conflict("The session can’t be read."))?;
    tokio::fs::write(folder.join(PARCEL), json)
        .await
        .map_err(io)?;
    tokio::fs::remove_file(stream).await.map_err(io)
}
