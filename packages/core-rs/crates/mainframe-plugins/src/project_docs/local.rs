//! Markdown files under one root directory.
//!
//! Containment: a `DocumentPath` has only plain segments, and resolving it
//! walks the root one segment at a time with `symlink_metadata`, refusing any
//! symlink, so a document can never name a file outside the root. A file is
//! read only if the inode opened is the one the walk inspected.
//!
//! Writes hold the store's lock across the revision check and the replace, and
//! go through a temporary dot-file in the target's directory: a create links it
//! into place (failing if the document appeared meanwhile), a replace renames
//! it over the old file. Either way readers see a whole document.

use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use tokio::sync::Mutex;

use super::{
    Document, DocumentEntry, DocumentError, DocumentPath, DocumentResult, ProjectDocumentStore,
    Revision, WriteCondition,
};

/// Documents under `root`, writable or served read-only in place.
pub struct LocalDocumentStore {
    root: PathBuf,
    writable: bool,
    write_lock: Mutex<()>,
}

impl LocalDocumentStore {
    /// A store that creates `root` on its first write.
    pub fn writable(root: impl Into<PathBuf>) -> Self {
        Self::new(root.into(), true)
    }

    /// A store over existing Markdown that rejects writes.
    pub fn read_only(root: impl Into<PathBuf>) -> Self {
        Self::new(root.into(), false)
    }

    fn new(root: PathBuf, writable: bool) -> Self {
        Self {
            root,
            writable,
            write_lock: Mutex::new(()),
        }
    }
}

impl ProjectDocumentStore for LocalDocumentStore {
    fn list(&self) -> DocumentResult<'_, Vec<DocumentEntry>> {
        let root = self.root.clone();
        Box::pin(blocking(move || list(&root)))
    }

    fn read<'a>(&'a self, path: &'a DocumentPath) -> DocumentResult<'a, Document> {
        let (root, path) = (self.root.clone(), path.clone());
        Box::pin(blocking(move || read(&root, &path)))
    }

    fn write<'a>(
        &'a self,
        path: &'a DocumentPath,
        content: &'a str,
        condition: &'a WriteCondition,
    ) -> DocumentResult<'a, Revision> {
        Box::pin(async move {
            if !self.writable {
                return Err(DocumentError::ReadOnly);
            }
            let _guard = self.write_lock.lock().await;
            let (root, path) = (self.root.clone(), path.clone());
            let (content, condition) = (content.to_string(), condition.clone());
            blocking(move || write(&root, &path, &content, &condition)).await
        })
    }
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, DocumentError> + Send + 'static,
) -> Result<T, DocumentError> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|err| DocumentError::Io(io::Error::other(err)))?
}

enum Node {
    Missing,
    Dir,
    File(Metadata),
}

fn node(path: &Path, document: &DocumentPath) -> Result<Node, DocumentError> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            Err(DocumentError::Symlink(document.to_string()))
        }
        Ok(meta) if meta.is_dir() => Ok(Node::Dir),
        Ok(meta) if meta.is_file() => Ok(Node::File(meta)),
        Ok(_) => Err(DocumentError::InvalidPath(document.to_string())),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(Node::Missing),
        Err(err) => Err(err.into()),
    }
}

/// The canonical root, or `None` while it does not exist.
fn existing_root(root: &Path) -> Result<Option<PathBuf>, DocumentError> {
    match fs::canonicalize(root) {
        Ok(path) => Ok(Some(path)),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.into()),
    }
}

/// The document's file below `root` and its metadata when it exists. Walks
/// without following symlinks; `create_dirs` makes missing directories.
fn resolve(
    root: &Path,
    document: &DocumentPath,
    create_dirs: bool,
) -> Result<(PathBuf, Option<Metadata>), DocumentError> {
    let invalid = || DocumentError::InvalidPath(document.to_string());
    let segments = document.segments().collect::<Vec<_>>();
    let Some((name, parents)) = segments.split_last() else {
        return Err(invalid());
    };
    let mut dir = root.to_path_buf();
    for segment in parents {
        dir.push(segment);
        match node(&dir, document)? {
            Node::Dir => {}
            Node::Missing if create_dirs => match fs::create_dir(&dir) {
                Ok(()) => {}
                // expected: a concurrent writer made it; re-check what it is
                Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {
                    if !matches!(node(&dir, document)?, Node::Dir) {
                        return Err(invalid());
                    }
                }
                Err(err) => return Err(err.into()),
            },
            Node::Missing => return Err(DocumentError::NotFound),
            Node::File(_) => return Err(invalid()),
        }
    }
    let file = dir.join(name);
    match node(&file, document)? {
        Node::File(meta) => Ok((file, Some(meta))),
        Node::Missing => Ok((file, None)),
        Node::Dir => Err(invalid()),
    }
}

/// Reads `path`, refusing it if the file opened is not the one `expected`
/// describes (the path was swapped, for a symlink or otherwise, after the walk).
fn read_checked(
    path: &Path,
    expected: &Metadata,
    document: &DocumentPath,
) -> Result<Vec<u8>, DocumentError> {
    let mut file = File::open(path)?;
    if !same_file(&file.metadata()?, expected) {
        return Err(DocumentError::Symlink(document.to_string()));
    }
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)?;
    Ok(bytes)
}

#[cfg(unix)]
fn same_file(opened: &Metadata, expected: &Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    opened.dev() == expected.dev() && opened.ino() == expected.ino()
}

#[cfg(not(unix))]
fn same_file(opened: &Metadata, _expected: &Metadata) -> bool {
    opened.is_file()
}

fn read(root: &Path, document: &DocumentPath) -> Result<Document, DocumentError> {
    let Some(root) = existing_root(root)? else {
        return Err(DocumentError::NotFound);
    };
    let (file, Some(meta)) = resolve(&root, document, false)? else {
        return Err(DocumentError::NotFound);
    };
    let bytes = read_checked(&file, &meta, document)?;
    let revision = Revision::of(&bytes);
    let content = String::from_utf8(bytes).map_err(|_| DocumentError::NotText)?;
    Ok(Document {
        path: document.clone(),
        revision,
        content,
    })
}

fn list(root: &Path) -> Result<Vec<DocumentEntry>, DocumentError> {
    let Some(root) = existing_root(root)? else {
        return Ok(Vec::new());
    };
    let mut entries = Vec::new();
    collect(&root, "", &mut entries)?;
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

/// Depth-first walk that never follows symlinks (`DirEntry::file_type` does
/// not) and skips dot-files and names that are not document paths.
fn collect(dir: &Path, prefix: &str, out: &mut Vec<DocumentEntry>) -> Result<(), DocumentError> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let relative = if prefix.is_empty() {
            name
        } else {
            format!("{prefix}/{name}")
        };
        let kind = entry.file_type()?;
        if kind.is_dir() {
            collect(&entry.path(), &relative, out)?;
        } else if kind.is_file()
            && let Ok(path) = DocumentPath::parse(&relative)
        {
            let bytes = fs::read(entry.path())?;
            out.push(DocumentEntry {
                path,
                revision: Revision::of(&bytes),
                size_bytes: bytes.len() as u64,
            });
        }
    }
    Ok(())
}

fn write(
    root: &Path,
    document: &DocumentPath,
    content: &str,
    condition: &WriteCondition,
) -> Result<Revision, DocumentError> {
    fs::create_dir_all(root)?;
    let root = fs::canonicalize(root)?;
    let (file, meta) = resolve(&root, document, true)?;
    let current = match &meta {
        Some(meta) => Some(Revision::of(&read_checked(&file, meta, document)?)),
        None => None,
    };
    let holds = match condition {
        WriteCondition::Absent => current.is_none(),
        WriteCondition::Matches(expected) => current.as_ref() == Some(expected),
    };
    if !holds {
        return Err(DocumentError::Conflict { current });
    }
    let parent = file
        .parent()
        .ok_or_else(|| DocumentError::InvalidPath(document.to_string()))?;
    let temp = parent.join(format!(".{}.tmp", nanoid::nanoid!()));
    let placed = stage(&temp, content.as_bytes()).and_then(|()| match condition {
        WriteCondition::Absent => fs::hard_link(&temp, &file).map_err(|err| {
            if err.kind() == io::ErrorKind::AlreadyExists {
                DocumentError::Conflict { current: None }
            } else {
                err.into()
            }
        }),
        WriteCondition::Matches(_) => fs::rename(&temp, &file).map_err(Into::into),
    });
    remove_temp(&temp);
    placed?;
    File::open(parent)?.sync_all()?;
    Ok(Revision::of(content.as_bytes()))
}

/// Writes and flushes the new bytes to a fresh temporary file.
fn stage(temp: &Path, bytes: &[u8]) -> Result<(), DocumentError> {
    let mut file = OpenOptions::new().write(true).create_new(true).open(temp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}

/// After a rename the temporary name is gone; after a link or a failure it
/// still names the staged bytes.
fn remove_temp(temp: &Path) {
    match fs::remove_file(temp) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::NotFound => {}
        Err(err) => tracing::warn!(error = %err, "could not remove a temporary document file"),
    }
}
