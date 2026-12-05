//! The daemon's local project documents: one store per project id, created
//! once and shared by every plugin context, so a project's write lock covers
//! every writer in the daemon.
//!
//! A project's documents live under `<projects dir>/<dir_name(id)>/docs/`.
//! Project ids are case-sensitive while the default macOS and Windows volumes
//! are not, so the directory name spells each uppercase letter as `_` plus
//! the lowercase letter, and a literal `_` as `__`. The result has no
//! uppercase letters, and the spelling decodes to exactly one id, so ids that
//! differ only in case get different directories on every volume.

use std::path::PathBuf;
use std::sync::Arc;

use dashmap::DashMap;
use mainframe_types::ids::is_safe_identifier;

use super::DocumentError;
use super::local::{LocalDocumentStore, Probe};

pub struct ProjectDocuments {
    projects_dir: PathBuf,
    stores: DashMap<String, Arc<LocalDocumentStore>>,
    probe: Probe,
}

impl ProjectDocuments {
    /// Documents under `projects_dir` (`<data dir>/projects`), which the
    /// daemon owns and trusts. Everything below it is opened without
    /// following symlinks.
    pub fn new(projects_dir: PathBuf) -> Self {
        Self {
            projects_dir,
            stores: DashMap::new(),
            probe: Probe::default(),
        }
    }

    #[cfg(test)]
    pub(crate) fn with_probe(projects_dir: PathBuf, probe: Probe) -> Self {
        Self {
            probe,
            ..Self::new(projects_dir)
        }
    }

    /// The writable store for `project_id`, the same one on every call.
    pub(crate) fn store(&self, project_id: &str) -> Result<Arc<LocalDocumentStore>, DocumentError> {
        if !is_safe_identifier(project_id) {
            return Err(DocumentError::InvalidProject(project_id.to_string()));
        }
        let store = self
            .stores
            .entry(project_id.to_string())
            .or_insert_with(|| {
                Arc::new(LocalDocumentStore::project(
                    self.projects_dir.clone(),
                    dir_name(project_id),
                    self.probe.clone(),
                ))
            });
        Ok(Arc::clone(store.value()))
    }
}

/// The directory name of a safe project id, unique under case folding.
pub(crate) fn dir_name(project_id: &str) -> String {
    let mut name = String::with_capacity(project_id.len() * 2);
    for c in project_id.chars() {
        match c {
            '_' => name.push_str("__"),
            c if c.is_ascii_uppercase() => {
                name.push('_');
                name.push(c.to_ascii_lowercase());
            }
            c => name.push(c),
        }
    }
    name
}
