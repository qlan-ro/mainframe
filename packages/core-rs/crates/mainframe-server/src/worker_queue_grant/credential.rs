//! The queue credential the workspace gateway keeps in an owner-only file.

use std::path::Path;

use mainframe_runtime::fs::read_owner_only;

const MAX_BYTES: usize = 256;

/// `None` until the gateway has fetched one.
pub(super) async fn read(file: &Path) -> Option<String> {
    let path = file.to_path_buf();
    let result = tokio::task::spawn_blocking(move || read_owner_only(&path, MAX_BYTES)).await;
    match result {
        Ok(Ok(text)) if !text.is_empty() => Some(text),
        Ok(Err(error)) if error.kind() != std::io::ErrorKind::NotFound => {
            tracing::warn!(%error, "queue credential cannot be read");
            None
        }
        _ => None,
    }
}

/// Makes the gateway fetch another, unless it already replaced the refused one.
pub(super) async fn forget(file: &Path, refused: String) {
    if read(file).await.is_some_and(|current| current == refused)
        && let Err(error) = tokio::fs::remove_file(file).await
    {
        tracing::warn!(%error, "refused queue credential was not removed");
    }
}
