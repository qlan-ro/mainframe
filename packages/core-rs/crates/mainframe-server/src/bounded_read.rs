use std::{io, path::Path};

use tokio::io::AsyncReadExt as _;

pub(crate) const MIB: u64 = 1024 * 1024;
pub(crate) const TEXT_LIMIT: u64 = 2 * MIB;

#[derive(Debug, thiserror::Error)]
pub(crate) enum ReadError {
    #[error("File exceeds the size limit")]
    TooLarge,
    #[error("Path is not a regular file")]
    NotRegular,
    #[error(transparent)]
    Io(#[from] io::Error),
}

pub(crate) async fn read(path: impl AsRef<Path>, limit: u64) -> Result<Vec<u8>, ReadError> {
    let mut options = tokio::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    options.custom_flags(rustix::fs::OFlags::NONBLOCK.bits() as i32);
    let file = options.open(path).await?;
    let metadata = file.metadata().await?;
    if !metadata.is_file() {
        return Err(ReadError::NotRegular);
    }
    if metadata.len() > limit {
        return Err(ReadError::TooLarge);
    }
    let mut bytes = Vec::new();
    file.take(limit.saturating_add(1))
        .read_to_end(&mut bytes)
        .await?;
    if bytes.len() as u64 > limit {
        return Err(ReadError::TooLarge);
    }
    Ok(bytes)
}
