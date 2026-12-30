use std::fs::Permissions;
use std::io::{self, Read, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::sync::Mutex;

mod ordering;

/// Both arguments must already be canonical paths.
pub fn is_within_base(real_base: &Path, real_target: &Path) -> bool {
    real_target.starts_with(real_base)
}

/// Missing or escaping paths fail closed, including symlinks and absolute paths.
pub async fn resolve_and_validate_path(base: &str, requested: &str) -> Option<String> {
    let real_base = tokio::fs::canonicalize(base).await.ok()?;
    let target = tokio::fs::canonicalize(Path::new(base).join(requested))
        .await
        .ok()?;
    is_within_base(&real_base, &target).then(|| target.to_string_lossy().into_owned())
}

/// Saves a user's file, creating the folders it is missing. A failed save leaves
/// the old contents. `path` must have its symlinks resolved. A device, a pipe or
/// a file that cannot be swapped for another is written in place.
pub async fn save_file(path: &Path, contents: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let replaceable = match tokio::fs::metadata(path).await {
        Ok(existing) if existing.is_file() => {
            // A rename would also replace a read-only file.
            let mut writable = tokio::fs::OpenOptions::new();
            writable.write(true).open(path).await?;
            true
        }
        Ok(_) => false,
        Err(error) if error.kind() == io::ErrorKind::NotFound => true,
        Err(error) => return Err(error),
    };
    if replaceable {
        match write_atomic(path, contents, false).await {
            // A closed folder, a name with no room for a suffix, or a mounted file.
            Err(error)
                if matches!(
                    error.source.kind(),
                    io::ErrorKind::PermissionDenied
                        | io::ErrorKind::InvalidFilename
                        | io::ErrorKind::ResourceBusy
                ) => {}
            written => return written.map_err(|error| error.source),
        }
    }
    tokio::fs::write(path, contents).await
}

/// Creates `path` and any missing parents with mode 0700. Existing directories
/// keep their mode; see [`restrict_to_owner`].
pub fn create_private_dir_all(path: &Path) -> io::Result<()> {
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(path)
}

/// Clears the group and other bits of an existing `path`, following symlinks
/// (0700 for a directory, 0600 for a file). A missing path is left alone.
pub fn restrict_to_owner(path: &Path) -> io::Result<()> {
    let metadata = match std::fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    if metadata.permissions().mode() & 0o077 == 0 {
        return Ok(());
    }
    let mode = if metadata.is_dir() { 0o700 } else { 0o600 };
    std::fs::set_permissions(path, Permissions::from_mode(mode))
}

/// Reads a secret, refusing a symlink or a file another login owns or can access.
pub fn read_owner_only(path: &Path, max_bytes: usize) -> io::Result<String> {
    let flags = rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK;
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(flags.bits().cast_signed())
        .open(path)?;
    let metadata = file.metadata()?;
    let private = metadata.is_file()
        && metadata.uid() == rustix::process::geteuid().as_raw()
        && metadata.mode() & 0o077 == 0;
    if !private {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "it must be a regular file only its owner can access",
        ));
    }
    let mut text = String::new();
    file.take(max_bytes as u64 + 1).read_to_string(&mut text)?;
    if text.len() > max_bytes {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "it is too large",
        ));
    }
    Ok(text)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AtomicWriteStage {
    Write,
    Rename,
}

#[derive(Debug, thiserror::Error)]
#[error("{source}")]
pub struct AtomicWriteError {
    pub path: PathBuf,
    pub stage: AtomicWriteStage,
    #[source]
    pub source: io::Error,
}

impl AtomicWriteError {
    fn write(path: &Path, source: io::Error) -> Self {
        Self {
            path: path.to_path_buf(),
            stage: AtomicWriteStage::Write,
            source,
        }
    }
}

/// Writes a unique sibling, syncs its contents and metadata, then renames it.
/// The directory is not fsynced: replacement is atomic, not crash-durable.
/// `owner_only` sets mode 0600 before any bytes are written; otherwise a file
/// being replaced keeps its permissions.
/// Submitted writes stay serialized through publication after caller cancellation.
pub async fn write_atomic(
    path: &Path,
    contents: &[u8],
    owner_only: bool,
) -> Result<(), AtomicWriteError> {
    let ordering = ordering::for_path(path).await?;
    write_ordered(path, contents, owner_only, ordering, || {}).await
}

/// Like [`write_atomic`], for contents too large to hold twice: `fill`
/// streams them straight into the sibling file, so nothing is buffered here.
pub async fn write_atomic_streaming(
    path: &Path,
    owner_only: bool,
    fill: impl FnOnce(&mut dyn Write) -> io::Result<()> + Send + 'static,
) -> Result<(), AtomicWriteError> {
    let ordering = ordering::for_path(path).await?;
    write_ordered_with(path, owner_only, ordering, || {}, fill).await
}

async fn write_ordered(
    path: &Path,
    contents: impl Into<Vec<u8>>,
    owner_only: bool,
    ordering: Arc<Mutex<()>>,
    before_rename: impl FnOnce() + Send + 'static,
) -> Result<(), AtomicWriteError> {
    let contents = contents.into();
    write_ordered_with(path, owner_only, ordering, before_rename, move |file| {
        file.write_all(&contents)
    })
    .await
}

async fn write_ordered_with(
    path: &Path,
    owner_only: bool,
    ordering: Arc<Mutex<()>>,
    before_rename: impl FnOnce() + Send + 'static,
    fill: impl FnOnce(&mut dyn Write) -> io::Result<()> + Send + 'static,
) -> Result<(), AtomicWriteError> {
    let guard = ordering.lock_owned().await;
    let path = path.to_path_buf();
    let error_path = path.clone();
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        write_atomic_with(&path, owner_only, before_rename, fill)
    })
    .await
    .map_err(|error| AtomicWriteError::write(&error_path, io::Error::other(error)))?
}

pub(crate) fn write_atomic_blocking(
    path: &Path,
    contents: &[u8],
    owner_only: bool,
    before_rename: impl FnOnce(),
) -> Result<(), AtomicWriteError> {
    write_atomic_with(path, owner_only, before_rename, |file| {
        file.write_all(contents)
    })
}

fn write_atomic_with(
    path: &Path,
    owner_only: bool,
    before_rename: impl FnOnce(),
    fill: impl FnOnce(&mut dyn Write) -> io::Result<()>,
) -> Result<(), AtomicWriteError> {
    let (temporary, mut file) = create_sibling(path, owner_only)?;
    let permissions = if owner_only {
        Some(Permissions::from_mode(0o600))
    } else {
        std::fs::metadata(path)
            .ok()
            .map(|target| target.permissions())
    };
    if let Some(permissions) = permissions {
        file.set_permissions(permissions)
            .map_err(|error| AtomicWriteError::write(&temporary.0, error))?;
    }
    {
        let mut buffered = io::BufWriter::new(&mut file);
        fill(&mut buffered)
            .and_then(|()| buffered.flush())
            .map_err(|error| AtomicWriteError::write(&temporary.0, error))?;
    }
    file.sync_all()
        .map_err(|error| AtomicWriteError::write(&temporary.0, error))?;
    drop(file);
    before_rename();
    std::fs::rename(&temporary.0, path).map_err(|source| AtomicWriteError {
        path: path.to_path_buf(),
        stage: AtomicWriteStage::Rename,
        source,
    })
}

fn create_sibling(
    path: &Path,
    owner_only: bool,
) -> Result<(Temporary, std::fs::File), AtomicWriteError> {
    loop {
        let mut name = path.as_os_str().to_os_string();
        name.push(format!(
            ".{}.{:016x}.tmp",
            std::process::id(),
            rand::random::<u64>()
        ));
        let temporary = PathBuf::from(name);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        if owner_only {
            options.mode(0o600);
        }
        match options.open(&temporary) {
            Ok(file) => return Ok((Temporary(temporary), file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(AtomicWriteError::write(&temporary, error)),
        }
    }
}

struct Temporary(PathBuf);

impl Drop for Temporary {
    fn drop(&mut self) {
        if let Err(error) = std::fs::remove_file(&self.0)
            && error.kind() != io::ErrorKind::NotFound
        {
            tracing::warn!(%error, path = %self.0.display(), "atomic write cleanup failed");
        }
    }
}

#[cfg(test)]
mod cancellation_tests;
#[cfg(test)]
#[path = "fs_tests.rs"]
mod tests;
