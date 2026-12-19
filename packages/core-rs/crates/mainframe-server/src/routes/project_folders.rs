//! Folder-link validation and the managed working directory of named projects.

use std::path::{Component, Path, PathBuf};

use mainframe_acp::session_setup::same_path;
use mainframe_types::chat::{Project, ProjectKind};

use crate::ctx::AppCtx;

const MAX_FOLDERS: usize = 64;

/// Why a requested working folder could not be bound to a project.
pub(crate) enum FolderSelectionError {
    Project(crate::respond::ApiError),
    Invalid(String),
    Internal(String),
}

/// Validates `requested` against `project_id`'s exact registered folders (for
/// named projects with links) or root path. Callers must hold
/// `lock_project_folders(project_id)` across this call and chat creation.
pub(crate) async fn resolve_working_folder(
    ctx: &AppCtx,
    project_id: &str,
    requested: &str,
) -> Result<(Project, Option<String>), FolderSelectionError> {
    let project = ctx
        .require_project(project_id)
        .await
        .map_err(FolderSelectionError::Project)?;
    if project.kind == ProjectKind::Named {
        let pid = project.id.clone();
        let folders = ctx
            .core
            .db
            .call(move |db| db.projects.folders(&pid))
            .await
            .map_err(|err| FolderSelectionError::Internal(err.to_string()))?;
        if !folders.is_empty() {
            return folders
                .into_iter()
                .find(|folder| same_path(requested, folder))
                .map(|folder| (project, Some(folder)))
                .ok_or_else(|| {
                    FolderSelectionError::Invalid(
                        "working folder is not linked to this project".to_string(),
                    )
                });
        }
    }
    if same_path(requested, &project.path) {
        Ok((project, None))
    } else {
        Err(FolderSelectionError::Invalid(
            "cwd is not the project's root or worktree".to_string(),
        ))
    }
}

/// Why a folder list was refused; its text is the 400 response body.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub(crate) struct InvalidFolders(String);
const MAX_SLUG_CHARS: usize = 40;

/// Each folder must be an absolute path to an existing directory, listed once.
/// Returns the paths in order with redundant separators removed.
pub(crate) async fn validate_folders(folders: Vec<String>) -> Result<Vec<String>, InvalidFolders> {
    if folders.len() > MAX_FOLDERS {
        return Err(InvalidFolders(format!(
            "A project can link at most {MAX_FOLDERS} folders"
        )));
    }
    let mut valid: Vec<String> = Vec::with_capacity(folders.len());
    for raw in folders {
        let folder = normalize(&raw)?;
        let is_dir = tokio::fs::metadata(&folder)
            .await
            .is_ok_and(|meta| meta.is_dir());
        if !is_dir {
            return Err(InvalidFolders(format!("{folder} is not a directory")));
        }
        if valid.contains(&folder) {
            return Err(InvalidFolders(format!("{folder} is linked more than once")));
        }
        valid.push(folder);
    }
    Ok(valid)
}

fn normalize(raw: &str) -> Result<String, InvalidFolders> {
    let path = Path::new(raw);
    if !path.is_absolute() {
        return Err(InvalidFolders(format!("{raw} is not an absolute path")));
    }
    if path.components().any(|c| c == Component::ParentDir) {
        return Err(InvalidFolders(format!(
            "{raw} must not contain .. segments"
        )));
    }
    Ok(path
        .components()
        .collect::<PathBuf>()
        .to_string_lossy()
        .into_owned())
}

/// Where managed project directories live, outside the app's data directory:
/// `~/Mainframe/Projects` for the default `~/.mainframe`, else a sibling of
/// the data directory so isolated daemons never share one.
pub(crate) fn managed_root(data_dir: &Path, home: Option<&Path>) -> PathBuf {
    if let Some(home) = home
        && data_dir == home.join(".mainframe")
    {
        return home.join("Mainframe").join("Projects");
    }
    let name = data_dir
        .file_name()
        .map_or_else(|| "mainframe".into(), |n| n.to_string_lossy().into_owned());
    data_dir.with_file_name(format!("{name}-projects"))
}

/// `<slug of name>-<id>`: readable in Finder and unique by the project id.
pub(crate) fn managed_dir_name(name: &str, id: &str) -> String {
    let mut slug = String::new();
    for c in name.chars() {
        if c.is_ascii_alphanumeric() {
            slug.push(c.to_ascii_lowercase());
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
        if slug.len() >= MAX_SLUG_CHARS {
            break;
        }
    }
    let slug = slug.trim_end_matches('-');
    let slug = if slug.is_empty() { "project" } else { slug };
    format!("{slug}-{id}")
}

#[cfg(test)]
#[path = "project_folders_tests.rs"]
mod tests;
