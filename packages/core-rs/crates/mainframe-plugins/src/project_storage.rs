//! The server-side project storage selection: which backend holds a project's
//! todos and work documents.
//!
//! Each project has exactly one backend for both resource types. Local is the
//! only backend and the default for every project: todos in the todos plugin's
//! SQLite database, new documents under `<data dir>/projects/<id>/docs/`.
//! Existing Markdown stays where it lives and can be served read-only in place
//! through `existing_documents`.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use dashmap::DashMap;
use mainframe_types::ids::is_safe_identifier;

use crate::project_docs::{DocumentError, LocalDocumentStore, ProjectDocumentStore};
use crate::todos::store::TodoStore;

/// Where a project's todos and documents live.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProjectBackend {
    Local,
}

pub struct ProjectStorage {
    local_todos: Arc<dyn TodoStore>,
    /// `<data dir>/projects`; `None` when the context has no storage.
    projects_dir: Option<PathBuf>,
    /// One store per project, so its write lock covers every writer.
    documents: DashMap<String, Arc<LocalDocumentStore>>,
}

impl ProjectStorage {
    pub(crate) fn local(local_todos: Arc<dyn TodoStore>, projects_dir: Option<PathBuf>) -> Self {
        Self {
            local_todos,
            projects_dir,
            documents: DashMap::new(),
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
    /// (no row, a no-op delete).
    pub(crate) fn todos_for_todo(&self, _id: &str) -> Arc<dyn TodoStore> {
        Arc::clone(&self.local_todos)
    }

    /// The writable document store for `project_id`.
    pub fn documents(
        &self,
        project_id: &str,
    ) -> Result<Arc<dyn ProjectDocumentStore>, DocumentError> {
        if !is_safe_identifier(project_id) {
            return Err(DocumentError::InvalidProject(project_id.to_string()));
        }
        let projects_dir = self
            .projects_dir
            .as_ref()
            .ok_or(DocumentError::Unavailable)?;
        match self.backend(project_id) {
            ProjectBackend::Local => {
                let store = self
                    .documents
                    .entry(project_id.to_string())
                    .or_insert_with(|| {
                        let root = projects_dir.join(project_id).join("docs");
                        Arc::new(LocalDocumentStore::writable(root))
                    });
                Ok(Arc::clone(store.value()) as Arc<dyn ProjectDocumentStore>)
            }
        }
    }

    /// Existing Markdown under `root` (such as a checkout's `docs/plans`),
    /// readable in place and never written.
    pub fn existing_documents(
        &self,
        root: &Path,
    ) -> Result<Arc<dyn ProjectDocumentStore>, DocumentError> {
        if self.projects_dir.is_none() {
            return Err(DocumentError::Unavailable);
        }
        if !root.is_absolute() {
            return Err(DocumentError::InvalidPath(root.display().to_string()));
        }
        Ok(Arc::new(LocalDocumentStore::read_only(root)))
    }
}
