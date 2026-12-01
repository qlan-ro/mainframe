//! Project work documents: Markdown files keyed by project and a relative
//! document path, read and written with revision checks.
//!
//! A revision is the SHA-256 of the document's bytes. A write names the
//! revision it was based on (or that the document must not exist yet), and a
//! write based on anything else fails with `Conflict` carrying the current
//! revision, so parallel editors fail cleanly and retry from the latest
//! version. The local implementation lives in `local`, and `registry` holds
//! the daemon's one store per project.

#[cfg(unix)]
mod dirfs;
mod local;
mod path;
mod registry;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_concurrency;
#[cfg(test)]
mod tests_containment;

use std::fmt;

use mainframe_adapter_api::BoxFuture;
use sha2::{Digest, Sha256};

pub use local::LocalDocumentStore;
pub use path::DocumentPath;
pub use registry::ProjectDocuments;
#[cfg(test)]
use registry::dir_name;

/// The content hash a document had when it was read or written.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Revision(String);

impl Revision {
    /// The revision of `bytes`: lowercase hex SHA-256.
    pub fn of(bytes: &[u8]) -> Self {
        Self(hex::encode(Sha256::digest(bytes)))
    }

    /// A revision a caller received earlier, such as from a client.
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Revision {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// One listed document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentEntry {
    pub path: DocumentPath,
    pub revision: Revision,
    pub size_bytes: u64,
}

/// A document's Markdown and the revision it was read at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Document {
    pub path: DocumentPath,
    pub revision: Revision,
    pub content: String,
}

/// What a write expects to find.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WriteCondition {
    /// Create only: the document must not exist yet.
    Absent,
    /// Replace only: the document must still be at this revision.
    Matches(Revision),
}

#[derive(Debug, thiserror::Error)]
pub enum DocumentError {
    /// A document path that is not a relative `.md` path of plain segments.
    #[error("invalid document path: {0:?}")]
    InvalidPath(String),
    /// A project id that is not a single safe path segment.
    #[error("invalid project id: {0:?}")]
    InvalidProject(String),
    /// A symlink inside the document root; documents never follow them.
    #[error("document path crosses a symlink: {0:?}")]
    Symlink(String),
    #[error("document not found")]
    NotFound,
    /// The document is not valid UTF-8 text.
    #[error("document is not UTF-8 text")]
    NotText,
    /// The write's condition did not hold; `current` is the revision on disk
    /// (`None` when the document does not exist).
    #[error("document revision conflict")]
    Conflict { current: Option<Revision> },
    /// The store serves existing documents in place and accepts no writes.
    #[error("document store is read-only")]
    ReadOnly,
    /// The write was published, so readers already see `revision`, but the
    /// directory sync after it failed and the change may not survive a
    /// crash. Treat `revision` as current: a retry on the previous revision
    /// conflicts.
    #[error("document written at {revision} but not synced to disk")]
    Unsynced {
        revision: Revision,
        #[source]
        source: std::io::Error,
    },
    /// The context has no document storage (its plugin lacks `storage`), or
    /// the platform has no handle-relative filesystem calls.
    #[error("project document storage is unavailable")]
    Unavailable,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

pub type DocumentResult<'a, T> = BoxFuture<'a, Result<T, DocumentError>>;

/// The documents of one project.
pub trait ProjectDocumentStore: Send + Sync {
    /// Every document, sorted by path. Symlinks and dot-files are skipped.
    fn list(&self) -> DocumentResult<'_, Vec<DocumentEntry>>;
    fn read<'a>(&'a self, path: &'a DocumentPath) -> DocumentResult<'a, Document>;
    /// Writes `content` when `condition` holds and returns the new revision.
    /// The replacement is atomic: readers see the old or the new document,
    /// never a partial one. `Unsynced` means the new document is in place
    /// but may not be durable; it carries the new revision.
    fn write<'a>(
        &'a self,
        path: &'a DocumentPath,
        content: &'a str,
        condition: &'a WriteCondition,
    ) -> DocumentResult<'a, Revision>;
}
