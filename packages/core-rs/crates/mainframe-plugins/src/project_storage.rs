//! The server-side project storage selection: which backend holds a project's
//! todos and work documents.
//!
//! Each project has exactly one backend for both resource types. Local is the
//! only backend and the default for every project: todos in the todos plugin's
//! SQLite database, new documents under the daemon's `ProjectDocuments`
//! (`<data dir>/projects/`). Existing Markdown stays where it lives and can be
//! served read-only in place through `existing_documents`.
//!
//! # Before adding a remote backend (GitHub Issues, Notion)
//!
//! The store traits can wrap remote calls, but routing cannot yet reach them:
//!
//! - The routes keyed by todo id alone (patch, move, delete, start-session,
//!   attachments) go through `todos_for_todo`, which answers every id with the local
//!   store. A todo created through a remote store would be looked up in
//!   SQLite on its next id-only request. Each stable Mainframe todo id first
//!   needs a record of its owning project and the provider's record for it,
//!   and `todos_for_todo` must resolve the id through that record.
//! - The GitHub sync (`todos_github`) stamps and re-reads rows in SQLite
//!   directly. Its sync stamps must be limited to projects whose backend is
//!   local, so a remote project's todos are never stamped or re-synced from
//!   SQLite.

use std::path::Path;
use std::sync::Arc;

use crate::project_docs::{
    DocumentError, LocalDocumentStore, ProjectDocumentStore, ProjectDocuments,
};
use crate::todos::store::TodoStore;

/// Where a project's todos and documents live.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProjectBackend {
    Local,
}

pub struct ProjectStorage {
    local_todos: Arc<dyn TodoStore>,
    /// The daemon's project documents; `None` when the context has no storage.
    documents: Option<Arc<ProjectDocuments>>,
}

impl ProjectStorage {
    pub(crate) fn local(
        local_todos: Arc<dyn TodoStore>,
        documents: Option<Arc<ProjectDocuments>>,
    ) -> Self {
        Self {
            local_todos,
            documents,
        }
    }

    /// The backend selected for `project_id`. No other backend exists yet, so
    /// every project uses the local one.
    pub fn backend(&self, _project_id: &str) -> ProjectBackend {
        ProjectBackend::Local
    }

    /// The todo store for `project_id`.
    pub(crate) fn todos_for_project(&self, project_id: &str) -> Arc<dyn TodoStore> {
        match self.backend(project_id) {
            ProjectBackend::Local => Arc::clone(&self.local_todos),
        }
    }

    /// The todo store that owns todo `id`, for the routes keyed by todo id
    /// alone. Todo ids are allocated by the local store, which therefore
    /// knows every id, and it answers an unknown id the way the routes expect
    /// (no row, a no-op delete). A remote backend needs the id resolution
    /// described in the module docs first.
    pub(crate) fn todos_for_todo(&self, _id: &str) -> Arc<dyn TodoStore> {
        Arc::clone(&self.local_todos)
    }

    /// The writable document store for `project_id`.
    pub fn documents(
        &self,
        project_id: &str,
    ) -> Result<Arc<dyn ProjectDocumentStore>, DocumentError> {
        let documents = self.documents.as_ref().ok_or(DocumentError::Unavailable)?;
        match self.backend(project_id) {
            ProjectBackend::Local => {
                Ok(documents.store(project_id)? as Arc<dyn ProjectDocumentStore>)
            }
        }
    }

    /// Existing Markdown under `root` (such as a checkout's `docs/plans`),
    /// readable in place and never written. `root` must be absolute and not
    /// a symlink.
    pub fn existing_documents(
        &self,
        root: &Path,
    ) -> Result<Arc<dyn ProjectDocumentStore>, DocumentError> {
        if self.documents.is_none() {
            return Err(DocumentError::Unavailable);
        }
        if !root.is_absolute() {
            return Err(DocumentError::InvalidPath(root.display().to_string()));
        }
        Ok(Arc::new(LocalDocumentStore::read_only(root)))
    }
}
