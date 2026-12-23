//! The reviewed copies that wait for their recipients, one file per chat.

use super::parcel::{Parcel, io};
use super::*;
use std::collections::HashSet;
use std::path::PathBuf;

fn kept_dir(ctx: &AppCtx) -> PathBuf {
    ctx.core.data_dir.join("move-offers")
}

/// Where the reviewed copy of the chat named `source` waits for its recipient.
pub(super) fn kept(ctx: &AppCtx, source: &str) -> PathBuf {
    kept_dir(ctx).join(source)
}

pub(super) async fn keep_files(
    ctx: &AppCtx,
    source: &str,
    parcel: &Parcel,
    files: &mainframe_git::ContinuationPayload,
) -> Result<(), ApiError> {
    let dir = kept_dir(ctx);
    tokio::fs::create_dir_all(&dir).await.map_err(io)?;
    remove_unlisted(ctx, &dir).await?;
    let (file, path) = tempfile::Builder::new()
        .prefix("arriving-")
        .tempfile_in(&dir)
        .map_err(io)?
        .into_parts();
    let mut file = tokio::fs::File::from_std(file);
    parcel.write(files, &mut file).await?;
    file.sync_all().await.map_err(io)?;
    path.persist(kept(ctx, source)).map_err(|e| io(e.error))
}

/// Files whose chat was deleted, or that a crash left behind.
async fn remove_unlisted(ctx: &AppCtx, dir: &std::path::Path) -> Result<(), ApiError> {
    let listed = |db: &DatabaseManager| {
        let rows = store::outgoing(db.connection())?;
        let ids = rows.iter().map(|row| source_id(db, &row.chat_id));
        ids.collect::<Result<HashSet<_>, _>>()
    };
    let listed = ctx.core.db.call(listed).await?;
    let mut entries = tokio::fs::read_dir(dir).await.map_err(io)?;
    while let Some(entry) = entries.next_entry().await.map_err(io)? {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let unwanted = match name.starts_with("arriving-") {
            true => transfer::is_unused(&entry).await,
            false => !listed.contains(name.as_ref()),
        };
        if unwanted {
            forget_file(&entry.path()).await;
        }
    }
    Ok(())
}

pub(super) async fn forget_file(path: &std::path::Path) {
    if let Err(error) = tokio::fs::remove_file(path).await
        && error.kind() != std::io::ErrorKind::NotFound
    {
        tracing::warn!(error = %error, "kept hand-off files not removed");
    }
}
