use super::*;

/// Saves a user's file, creating the folders it is missing. A failed save leaves
/// the old contents. `path` must have its symlinks resolved. A device, a pipe or
/// a file that cannot be swapped for another is written in place.
pub async fn save_file(path: &Path, contents: &[u8]) -> io::Result<()> {
    save(path, contents, true, || Ok(())).await
}

/// Compare the original bytes under the writer lock immediately before publication.
pub async fn save_if_unchanged(path: &Path, contents: &[u8], base: Option<&str>) -> io::Result<()> {
    let target = path.to_owned();
    let base = base.map(str::to_owned);
    save(path, contents, base.is_none(), move || {
        check_base(&target, base.as_deref())
    })
    .await
}

fn check_base(path: &Path, base: Option<&str>) -> io::Result<()> {
    let conflict = || io::Error::from(io::ErrorKind::AlreadyExists);
    let mut options = std::fs::OpenOptions::new();
    options
        .read(true)
        .custom_flags(rustix::fs::OFlags::NONBLOCK.bits().cast_signed());
    let file = match options.open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound && base.is_none() => return Ok(()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(conflict()),
        Err(e) => return Err(e),
    };
    let expected = base.ok_or_else(conflict)?;
    if !file.metadata()?.is_file() {
        return Err(conflict());
    }
    let mut bytes = Vec::new();
    file.take(expected.len() as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes != expected.as_bytes() {
        return Err(conflict());
    }
    Ok(())
}

async fn save(
    path: &Path,
    contents: &[u8],
    create: bool,
    check: impl Fn() -> io::Result<()> + Send + Sync + 'static,
) -> io::Result<()> {
    if create && let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let replaceable = can_replace(path, create).await?;
    let ordering = ordering::for_path(path).await.map_err(|e| e.source)?;
    let check = Arc::new(check);
    if replaceable {
        let verify = check.clone();
        let data = contents.to_vec();
        let result = write_ordered_with(
            path,
            false,
            ordering.clone(),
            move || verify(),
            move |out| out.write_all(&data),
        )
        .await;
        match result {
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
    let guard = ordering.lock_owned().await;
    let data = contents.to_vec();
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        check()?;
        std::fs::write(path, data)
    })
    .await
    .map_err(io::Error::other)?
}

async fn can_replace(path: &Path, create: bool) -> io::Result<bool> {
    match tokio::fs::metadata(path).await {
        Ok(existing) if existing.is_file() => {
            // A rename would also replace a read-only file.
            let mut writable = tokio::fs::OpenOptions::new();
            writable.write(true).open(path).await?;
            Ok(true)
        }
        Ok(_) => Ok(false),
        Err(error) if error.kind() == io::ErrorKind::NotFound && create => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            Err(io::ErrorKind::AlreadyExists.into())
        }
        Err(error) => Err(error),
    }
}
