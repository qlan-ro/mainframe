use std::{io, path::Path};

use std::fs::{File, Metadata};
use std::io::Read;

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
    let path = path.as_ref().to_owned();
    tokio::task::spawn_blocking(move || {
        #[cfg(unix)]
        use std::os::unix::fs::OpenOptionsExt;
        let mut options = std::fs::OpenOptions::new();
        options.read(true);
        #[cfg(unix)]
        options.custom_flags(rustix::fs::OFlags::NONBLOCK.bits() as i32);
        read_open(options.open(path)?, limit)
    })
    .await
    .map_err(io::Error::other)?
}

pub(crate) fn check(file: &File, limit: u64) -> Result<Metadata, ReadError> {
    let metadata = file.metadata()?;
    if !metadata.is_file() {
        return Err(ReadError::NotRegular);
    }
    if metadata.len() > limit {
        return Err(ReadError::TooLarge);
    }
    Ok(metadata)
}

pub(crate) fn read_open(file: File, limit: u64) -> Result<Vec<u8>, ReadError> {
    check(&file, limit)?;
    let mut bytes = Vec::new();
    file.take(limit.saturating_add(1)).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(ReadError::TooLarge);
    }
    Ok(bytes)
}

#[cfg(unix)]
pub(crate) fn open_canonical(path: &Path) -> io::Result<File> {
    use rustix::fs::{Mode, OFlags, open, openat};
    use std::path::Component;
    let flags = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW;
    let mut directory = open("/", flags | OFlags::DIRECTORY, Mode::empty())?;
    let mut parts = path.components().peekable();
    if parts.next() != Some(Component::RootDir) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    while let Some(part) = parts.next() {
        let Component::Normal(name) = part else {
            return Err(io::ErrorKind::InvalidInput.into());
        };
        if parts.peek().is_none() {
            return Ok(openat(directory, name, flags | OFlags::NONBLOCK, Mode::empty())?.into());
        }
        directory = openat(directory, name, flags | OFlags::DIRECTORY, Mode::empty())?;
    }
    Err(io::ErrorKind::InvalidInput.into())
}

#[cfg(not(unix))]
pub(crate) fn open_canonical(_: &Path) -> io::Result<File> {
    Err(io::ErrorKind::Unsupported.into())
}
