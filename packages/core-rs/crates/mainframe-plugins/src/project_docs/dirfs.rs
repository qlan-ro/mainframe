//! Handle-relative filesystem work for `LocalDocumentStore`. Every lookup
//! below the trusted base is an `openat` on the handle of the directory above
//! it, with `O_NOFOLLOW`, and every write acts on the parent directory's
//! handle (`linkat`, `renameat`, `unlinkat`), so no step re-resolves a path.

use std::ffi::OsStr;
use std::fs::File;
use std::io::{self, Read as _, Write as _};
use std::os::fd::{AsFd, OwnedFd};

use rustix::fs::{AtFlags, CWD, Dir, FileType, Mode, OFlags};
use rustix::io::Errno;

use super::local::{Anchor, Probe};
use super::{Document, DocumentEntry, DocumentError, DocumentPath, Revision, WriteCondition};

const DIR_FLAGS: OFlags = OFlags::RDONLY
    .union(OFlags::DIRECTORY)
    .union(OFlags::NOFOLLOW)
    .union(OFlags::CLOEXEC);
/// `NONBLOCK` so a FIFO planted under a document name cannot hang the open.
const FILE_FLAGS: OFlags = OFlags::RDONLY
    .union(OFlags::NOFOLLOW)
    .union(OFlags::NONBLOCK)
    .union(OFlags::CLOEXEC);

/// Why an `openat` without following found no directory or file: a symlink,
/// or something of the wrong type. Linux answers a symlink under
/// `O_DIRECTORY | O_NOFOLLOW` with `ENOTDIR` rather than `ELOOP`.
fn refused(dir: impl AsFd, name: &OsStr, label: &str) -> DocumentError {
    match rustix::fs::statat(dir, name, AtFlags::SYMLINK_NOFOLLOW) {
        Ok(stat) if FileType::from_raw_mode(stat.st_mode) == FileType::Symlink => {
            DocumentError::Symlink(label.to_string())
        }
        _ => DocumentError::InvalidPath(label.to_string()),
    }
}

/// Opens directory `name` in `dir`, making it first when `create`. `None`
/// when it does not exist and `create` is off.
fn open_dir(
    dir: impl AsFd,
    name: &OsStr,
    create: bool,
    label: &str,
) -> Result<Option<OwnedFd>, DocumentError> {
    let dir = dir.as_fd();
    let mut made = false;
    loop {
        match rustix::fs::openat(dir, name, DIR_FLAGS, Mode::empty()) {
            Ok(fd) => return Ok(Some(fd)),
            Err(Errno::NOENT) if create && !made => {
                made = true;
                match rustix::fs::mkdirat(dir, name, Mode::from_raw_mode(0o755)) {
                    // expected: a concurrent writer made it; open what is there
                    Ok(()) | Err(Errno::EXIST) => {}
                    Err(err) => return Err(io::Error::from(err).into()),
                }
            }
            Err(Errno::NOENT) if !create => return Ok(None),
            Err(Errno::LOOP | Errno::NOTDIR) => return Err(refused(dir, name, label)),
            Err(err) => return Err(io::Error::from(err).into()),
        }
    }
}

/// The root directory's handle; `None` while it does not exist and `create`
/// is off. The base is trusted and opened as given.
fn open_root(anchor: &Anchor, create: bool) -> Result<Option<OwnedFd>, DocumentError> {
    if create {
        std::fs::create_dir_all(&anchor.base)?;
    }
    let base_flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC;
    let mut dir = match rustix::fs::openat(CWD, &anchor.base, base_flags, Mode::empty()) {
        Ok(fd) => fd,
        Err(Errno::NOENT) => return Ok(None),
        Err(err) => return Err(io::Error::from(err).into()),
    };
    let label = anchor.label();
    for name in &anchor.below {
        match open_dir(&dir, name, create, &label)? {
            Some(next) => dir = next,
            None => return Ok(None),
        }
    }
    Ok(Some(dir))
}

/// The handle of the document's parent directory, walked from the root.
fn open_parent(
    root: OwnedFd,
    document: &DocumentPath,
    create: bool,
    probe: &Probe,
) -> Result<Option<OwnedFd>, DocumentError> {
    let segments = document.segments().collect::<Vec<_>>();
    let mut dir = root;
    for name in &segments[..segments.len().saturating_sub(1)] {
        match open_dir(&dir, OsStr::new(name), create, document.as_str())? {
            Some(next) => dir = next,
            None => return Ok(None),
        }
    }
    probe.hit(document.as_str());
    Ok(Some(dir))
}

/// The bytes of regular file `name` in `dir`; `None` when it does not exist.
fn read_file(dir: impl AsFd, name: &str, label: &str) -> Result<Option<Vec<u8>>, DocumentError> {
    let dir = dir.as_fd();
    let fd = match rustix::fs::openat(dir, name, FILE_FLAGS, Mode::empty()) {
        Ok(fd) => fd,
        Err(Errno::NOENT) => return Ok(None),
        Err(Errno::LOOP) => return Err(refused(dir, OsStr::new(name), label)),
        Err(err) => return Err(io::Error::from(err).into()),
    };
    let mut file = File::from(fd);
    if !file.metadata()?.is_file() {
        return Err(DocumentError::InvalidPath(label.to_string()));
    }
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)?;
    Ok(Some(bytes))
}

fn file_name(document: &DocumentPath) -> &str {
    document.segments().last().unwrap_or_default()
}

pub(super) fn read(
    anchor: &Anchor,
    document: &DocumentPath,
    probe: &Probe,
) -> Result<Document, DocumentError> {
    let Some(root) = open_root(anchor, false)? else {
        return Err(DocumentError::NotFound);
    };
    let Some(dir) = open_parent(root, document, false, probe)? else {
        return Err(DocumentError::NotFound);
    };
    let bytes =
        read_file(&dir, file_name(document), document.as_str())?.ok_or(DocumentError::NotFound)?;
    let revision = Revision::of(&bytes);
    let content = String::from_utf8(bytes).map_err(|_| DocumentError::NotText)?;
    Ok(Document {
        path: document.clone(),
        revision,
        content,
    })
}

pub(super) fn list(anchor: &Anchor, probe: &Probe) -> Result<Vec<DocumentEntry>, DocumentError> {
    let Some(root) = open_root(anchor, false)? else {
        return Ok(Vec::new());
    };
    let mut entries = Vec::new();
    collect(&root, "", &mut entries, probe)?;
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

/// The names in `dir` with their types, skipping dot-files and non-UTF-8
/// names. Read in full before descending, so the walk never interleaves.
fn entries(dir: &OwnedFd) -> Result<Vec<(String, FileType)>, DocumentError> {
    let mut names = Vec::new();
    for entry in Dir::read_from(dir).map_err(io::Error::from)? {
        let entry = entry.map_err(io::Error::from)?;
        let Ok(name) = entry.file_name().to_str() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let kind = match entry.file_type() {
            FileType::Unknown => rustix::fs::statat(dir, name, AtFlags::SYMLINK_NOFOLLOW)
                .map(|stat| FileType::from_raw_mode(stat.st_mode))
                .unwrap_or(FileType::Unknown),
            kind => kind,
        };
        names.push((name.to_string(), kind));
    }
    Ok(names)
}

/// Depth-first walk over directory handles. Symlinks, and entries swapped
/// for a symlink or another type after they were listed, are skipped.
fn collect(
    dir: &OwnedFd,
    prefix: &str,
    out: &mut Vec<DocumentEntry>,
    probe: &Probe,
) -> Result<(), DocumentError> {
    probe.hit(prefix);
    for (name, kind) in entries(dir)? {
        let relative = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        let skipped = |err: &DocumentError| {
            matches!(
                err,
                DocumentError::Symlink(_) | DocumentError::InvalidPath(_)
            )
        };
        if kind == FileType::Directory {
            match open_dir(dir, OsStr::new(&name), false, &relative) {
                Ok(Some(sub)) => collect(&sub, &relative, out, probe)?,
                Ok(None) => {}
                Err(err) if skipped(&err) => {}
                Err(err) => return Err(err),
            }
        } else if kind == FileType::RegularFile
            && let Ok(path) = DocumentPath::parse(&relative)
        {
            match read_file(dir, &name, &relative) {
                Ok(Some(bytes)) => out.push(DocumentEntry {
                    path,
                    revision: Revision::of(&bytes),
                    size_bytes: bytes.len() as u64,
                }),
                Ok(None) => {}
                Err(err) if skipped(&err) => {}
                Err(err) => return Err(err),
            }
        }
    }
    Ok(())
}

pub(super) fn write(
    anchor: &Anchor,
    document: &DocumentPath,
    content: &str,
    condition: &WriteCondition,
    probe: &Probe,
) -> Result<Revision, DocumentError> {
    let root = open_root(anchor, true)?.ok_or(DocumentError::NotFound)?;
    let dir = open_parent(root, document, true, probe)?.ok_or(DocumentError::NotFound)?;
    let name = file_name(document);
    let current = read_file(&dir, name, document.as_str())?.map(|bytes| Revision::of(&bytes));
    let holds = match condition {
        WriteCondition::Absent => current.is_none(),
        WriteCondition::Matches(expected) => current.as_ref() == Some(expected),
    };
    if !holds {
        return Err(DocumentError::Conflict { current });
    }
    let temp = format!(".{}.tmp", nanoid::nanoid!());
    let placed = stage(&dir, &temp, content.as_bytes()).and_then(|()| match condition {
        WriteCondition::Absent => {
            match rustix::fs::linkat(&dir, &temp, &dir, name, AtFlags::empty()) {
                Ok(()) => Ok(()),
                Err(Errno::EXIST) => Err(DocumentError::Conflict { current: None }),
                Err(err) => Err(io::Error::from(err).into()),
            }
        }
        WriteCondition::Matches(_) => {
            rustix::fs::renameat(&dir, &temp, &dir, name).map_err(|err| io::Error::from(err).into())
        }
    });
    remove_temp(&dir, &temp);
    placed?;
    let revision = Revision::of(content.as_bytes());
    // The new bytes are published; only their durability is in doubt now.
    match probe.sync_dir(&dir) {
        Ok(()) => Ok(revision),
        Err(source) => Err(DocumentError::Unsynced { revision, source }),
    }
}

/// Writes and flushes the new bytes to a fresh temporary file in `dir`.
fn stage(dir: &OwnedFd, temp: &str, bytes: &[u8]) -> Result<(), DocumentError> {
    let flags = OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let fd = rustix::fs::openat(dir, temp, flags, Mode::from_raw_mode(0o644))
        .map_err(io::Error::from)?;
    let mut file = File::from(fd);
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}

/// After a rename the temporary name is gone; after a link or a failure it
/// still names the staged bytes.
fn remove_temp(dir: &OwnedFd, temp: &str) {
    match rustix::fs::unlinkat(dir, temp, AtFlags::empty()) {
        Ok(()) | Err(Errno::NOENT) => {}
        Err(err) => tracing::warn!(error = %err, "could not remove a temporary document file"),
    }
}
