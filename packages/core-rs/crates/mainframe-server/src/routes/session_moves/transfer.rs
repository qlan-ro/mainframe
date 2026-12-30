//! The bundle of a move as one binary stream: out of the source, and into a
//! folder on the destination where staging finds it.

use super::*;
use crate::routes::body::RequestJson;
use axum::body::Body;
use axum::extract::Path;
use axum::http::{HeaderValue, header};
use futures_util::TryStreamExt as _;
use mainframe_git::{
    ContinuationPayload, load_continuation, read_continuation, stream_length, write_continuation,
};
use std::path::PathBuf;
use std::time::Duration;
use tokio_util::io::{ReaderStream, StreamReader};

pub(crate) const MOVE_CONTENT_TYPE: &str = "application/x-mainframe-move";
const PIPE_BYTES: usize = 64 * 1024;
/// How long files sent for a move that was never staged are kept.
const UNUSED_FOR: Duration = Duration::from_secs(24 * 60 * 60);

pub(super) async fn export(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<source::Check>,
) -> Result<Response, ApiError> {
    let payload = source::prepare(&ctx, &id, &body.0?).await?;
    let length = stream_length(&payload).map_err(git_error)?;
    let (near, far) = tokio::io::duplex(PIPE_BYTES);
    tokio::spawn(async move {
        let mut near = near;
        if let Err(error) = write_continuation(&payload, &mut near).await {
            tracing::warn!(chat_id = id, error = %error, "sending a move stopped");
        }
    });
    let mut response = Response::new(Body::from_stream(ReaderStream::new(far)));
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(MOVE_CONTENT_TYPE),
    );
    // The declared length turns a stream that breaks off into a failed download.
    headers.insert(header::CONTENT_LENGTH, HeaderValue::from(length));
    Ok(response)
}

pub(super) fn inbox(ctx: &AppCtx) -> PathBuf {
    ctx.core.data_dir.join("move-uploads")
}

fn stopped(error: ContinuationError) -> ApiError {
    match error {
        ContinuationError::Io(_) => conflict("The transfer stopped. Send the files again."),
        other => git_error(other),
    }
}

/// Receives the bundle of `move_id`. Sending it again replaces it.
pub(super) async fn upload(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, move_id)): Path<(String, String)>,
    body: Body,
) -> Result<Response, ApiError> {
    check_move_id(&move_id)?;
    ctx.require_project(&project).await?;
    let inbox = inbox(&ctx);
    remove_unused(&inbox).await;
    let arriving = tempfile_in(&inbox).await.map_err(|e| stopped(e.into()))?;
    let bytes = body.into_data_stream().map_err(std::io::Error::other);
    let payload = read_continuation(StreamReader::new(bytes), arriving.path())
        .await
        .map_err(stopped)?;
    let _guard = ctx.chat.chat_manager.lock_project_folders(&project).await;
    forget(&ctx, &move_id).await;
    tokio::fs::rename(arriving.path(), inbox.join(&move_id))
        .await
        .map_err(|error| stopped(error.into()))?;
    Ok(ok(serde_json::json!({
        "moveId": move_id,
        "fingerprint": payload.manifest.fingerprint,
        "bytes": payload.bundle.bytes(),
    })))
}

pub(super) async fn tempfile_in(inbox: &std::path::Path) -> std::io::Result<tempfile::TempDir> {
    tokio::fs::create_dir_all(inbox).await?;
    tempfile::Builder::new()
        .prefix("arriving-")
        .tempdir_in(inbox)
}

/// What [`upload`] stored for `move_id`, if anything.
pub(super) async fn uploaded(
    ctx: &AppCtx,
    move_id: &str,
) -> Result<Option<ContinuationPayload>, ApiError> {
    load_continuation(&inbox(ctx).join(move_id))
        .await
        .map_err(stopped)
}

pub(super) async fn forget(ctx: &AppCtx, move_id: &str) {
    remove(&inbox(ctx).join(move_id)).await;
}

async fn remove(folder: &std::path::Path) {
    if let Err(error) = tokio::fs::remove_dir_all(folder).await
        && error.kind() != std::io::ErrorKind::NotFound
    {
        tracing::warn!(error = %error, "received move files not removed");
    }
}

pub(super) async fn remove_unused(inbox: &std::path::Path) {
    let Ok(mut entries) = tokio::fs::read_dir(inbox).await else {
        return;
    };
    while let Ok(Some(entry)) = entries.next_entry().await {
        if is_unused(&entry).await {
            remove(&entry.path()).await;
        }
    }
}

pub(super) async fn is_unused(entry: &tokio::fs::DirEntry) -> bool {
    let changed = entry.metadata().await.and_then(|meta| meta.modified());
    changed.is_ok_and(|time| time.elapsed().is_ok_and(|age| age > UNUSED_FOR))
}
