//! Markdown files under one root directory.
//!
//! Containment: a store trusts only the directory its root sits in. The root
//! itself, every directory below it and the document are opened relative to
//! the directory handle above them without following symlinks, and every
//! later step (the read, the temporary file, the link or rename) acts on those
//! handles rather than on a path looked up again. A symlink anywhere from the
//! root down is refused, and a directory renamed or replaced mid-operation
//! cannot redirect it: the operation finishes in the directory it opened.
//! The filesystem work lives in `dirfs`.
//!
//! Writes hold the project's lock across the revision check and the replace.
//! The lock guard moves into the blocking job, so a caller that stops waiting
//! does not release it before the replace finishes. Writers outside the
//! daemon are not covered: the revision check cannot stop a process that
//! edits the files directly.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::sync::Mutex;

#[cfg(unix)]
use super::dirfs;
use super::{
    Document, DocumentEntry, DocumentError, DocumentPath, DocumentResult, ProjectDocumentStore,
    Revision, WriteCondition,
};

/// Where a store's root is: the trusted directory `base`, then `below`, the
/// directories from `base` down to the root, opened without following links.
/// Segments stay `OsString`s so a name that is not UTF-8 is still checked.
#[derive(Debug, Clone)]
pub(super) struct Anchor {
    pub base: PathBuf,
    pub below: Vec<OsString>,
}

impl Anchor {
    /// `root` itself is untrusted; only the directory it sits in is. A root
    /// with no final name (`/`, or a path ending in `..`) has no untrusted
    /// segment: the directory it names is reached through trusted ones.
    pub(super) fn of_root(root: &Path) -> Self {
        let Some(name) = root.file_name() else {
            return Self {
                base: root.to_path_buf(),
                below: Vec::new(),
            };
        };
        let base = match root.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => parent.to_path_buf(),
            _ => PathBuf::from("."),
        };
        Self {
            base,
            below: vec![name.to_os_string()],
        }
    }

    /// The anchor's segments as a display path, for errors.
    pub fn label(&self) -> String {
        let segments = self.below.iter().map(|name| name.to_string_lossy());
        segments.collect::<Vec<_>>().join("/")
    }
}

/// Test hook: called with the document path once the walk holds its parent
/// directory (reads and writes), and with a directory's relative path once a
/// listing has opened it. It can also fail the directory sync that follows a
/// published write. Production builds carry nothing.
#[derive(Clone, Default)]
pub(crate) struct Probe {
    #[cfg(test)]
    hook: Option<ProbeHook>,
    #[cfg(test)]
    fail_dir_sync: bool,
}

#[cfg(test)]
type ProbeHook = Arc<dyn Fn(&str) + Send + Sync>;

impl Probe {
    #[cfg(test)]
    pub(crate) fn new(hook: impl Fn(&str) + Send + Sync + 'static) -> Self {
        Self {
            hook: Some(Arc::new(hook)),
            ..Self::default()
        }
    }

    /// A probe whose directory syncs fail, as on a disk error after the
    /// new bytes were linked or renamed into place.
    #[cfg(test)]
    pub(crate) fn failing_dir_sync() -> Self {
        Self {
            fail_dir_sync: true,
            ..Self::default()
        }
    }

    /// Flushes `dir`'s entries to disk.
    #[cfg(unix)]
    pub(super) fn sync_dir(&self, dir: impl std::os::fd::AsFd) -> std::io::Result<()> {
        #[cfg(test)]
        if self.fail_dir_sync {
            return Err(std::io::Error::other("injected directory sync failure"));
        }
        rustix::fs::fsync(dir).map_err(std::io::Error::from)
    }

    pub(super) fn hit(&self, _at: &str) {
        #[cfg(test)]
        if let Some(hook) = &self.hook {
            hook(_at);
        }
    }
}

/// Documents under one root, writable or served read-only in place.
pub struct LocalDocumentStore {
    anchor: Anchor,
    writable: bool,
    write_lock: Arc<Mutex<()>>,
    probe: Probe,
}

impl LocalDocumentStore {
    /// A store that creates `root` on its first write. Only `root`'s parent
    /// is trusted; `root` must not be a symlink. Test-only: its write lock is
    /// its own, so production writers get their stores from
    /// `ProjectDocuments`, which shares one lock per project.
    #[cfg(test)]
    pub(crate) fn writable(root: impl Into<PathBuf>) -> Self {
        Self::new(Anchor::of_root(&root.into()), true)
    }

    /// A store over existing Markdown that rejects writes. Only `root`'s
    /// parent is trusted; `root` must not be a symlink.
    pub fn read_only(root: impl Into<PathBuf>) -> Self {
        Self::new(Anchor::of_root(&root.into()), false)
    }

    /// The writable store of a project directory below `projects_dir`.
    pub(super) fn project(projects_dir: PathBuf, dir_name: String, probe: Probe) -> Self {
        let anchor = Anchor {
            base: projects_dir,
            below: vec![dir_name.into(), "docs".into()],
        };
        Self {
            probe,
            ..Self::new(anchor, true)
        }
    }

    fn new(anchor: Anchor, writable: bool) -> Self {
        Self {
            anchor,
            writable,
            write_lock: Arc::new(Mutex::new(())),
            probe: Probe::default(),
        }
    }

    #[cfg(test)]
    pub(crate) fn with_probe(self, probe: Probe) -> Self {
        Self { probe, ..self }
    }
}

impl ProjectDocumentStore for LocalDocumentStore {
    fn list(&self) -> DocumentResult<'_, Vec<DocumentEntry>> {
        let (anchor, probe) = (self.anchor.clone(), self.probe.clone());
        Box::pin(blocking(move || dirfs::list(&anchor, &probe)))
    }

    fn read<'a>(&'a self, path: &'a DocumentPath) -> DocumentResult<'a, Document> {
        let (anchor, probe, path) = (self.anchor.clone(), self.probe.clone(), path.clone());
        Box::pin(blocking(move || dirfs::read(&anchor, &path, &probe)))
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
            let guard = Arc::clone(&self.write_lock).lock_owned().await;
            let (anchor, probe, path) = (self.anchor.clone(), self.probe.clone(), path.clone());
            let (content, condition) = (content.to_string(), condition.clone());
            blocking(move || {
                // Held until the replace is done, even if the caller is gone.
                let _guard = guard;
                dirfs::write(&anchor, &path, &content, &condition, &probe)
            })
            .await
        })
    }
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, DocumentError> + Send + 'static,
) -> Result<T, DocumentError> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|err| DocumentError::Io(std::io::Error::other(err)))?
}

/// Without handle-relative, no-follow filesystem calls the containment above
/// cannot be guaranteed, so other platforms have no local documents.
#[cfg(not(unix))]
mod dirfs {
    use super::{Anchor, Probe};
    use crate::project_docs::{
        Document, DocumentEntry, DocumentError, DocumentPath, Revision, WriteCondition,
    };

    pub fn list(_: &Anchor, _: &Probe) -> Result<Vec<DocumentEntry>, DocumentError> {
        Err(DocumentError::Unavailable)
    }

    pub fn read(_: &Anchor, _: &DocumentPath, _: &Probe) -> Result<Document, DocumentError> {
        Err(DocumentError::Unavailable)
    }

    pub fn write(
        _: &Anchor,
        _: &DocumentPath,
        _: &str,
        _: &WriteCondition,
        _: &Probe,
    ) -> Result<Revision, DocumentError> {
        Err(DocumentError::Unavailable)
    }
}
