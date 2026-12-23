//! The reviewed copies that wait for their recipients, one file per chat.

use super::parcel::{Parcel, io};
use super::*;
use mainframe_types::events::DaemonEvent;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Weak;
use tokio::sync::broadcast::{Receiver, error::RecvError};

/// Removes what a chat's deletion or a crash left, now and whenever a chat ends.
pub(crate) fn watch_kept(ctx: &Arc<AppCtx>) {
    let events = ctx.core.broadcast.subscribe();
    tokio::spawn(watch(Arc::downgrade(ctx), events));
}

async fn watch(ctx: Weak<AppCtx>, mut events: Receiver<DaemonEvent>) {
    while let Some(ctx) = ctx.upgrade() {
        let guard = lock(&ctx).await;
        if let Err(error) = remove_unlisted(&ctx).await {
            tracing::warn!(error = %error, "kept hand-off files not checked");
        }
        drop((guard, ctx));
        loop {
            match events.recv().await {
                Ok(DaemonEvent::ChatEnded { .. }) | Err(RecvError::Lagged(_)) => break,
                Ok(_) => {}
                Err(RecvError::Closed) => return,
            }
        }
    }
}

/// Held from writing a chat's file until its row names it.
pub(super) async fn lock(ctx: &AppCtx) -> tokio::sync::OwnedMutexGuard<()> {
    let manager = &ctx.chat.chat_manager;
    manager.lock_project_folders("handoff-files").await
}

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
    remove_unlisted(ctx).await?;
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
async fn remove_unlisted(ctx: &AppCtx) -> Result<(), ApiError> {
    let mut entries = match tokio::fs::read_dir(kept_dir(ctx)).await {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(io(error)),
    };
    let listed = |db: &DatabaseManager| {
        let rows = store::outgoing(db.connection())?;
        let kept = rows.iter().filter(|row| !row.chat_deleted);
        let ids = kept.map(|row| source_id(db, &row.chat_id));
        ids.collect::<Result<HashSet<_>, _>>()
    };
    let listed = ctx.core.db.call(listed).await?;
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
