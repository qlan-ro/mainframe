//! Resolves and protects the destination worktree path.

use std::path::{Component, Path, PathBuf};

use super::{ContinuationError, ContinuationResult, ContinuationTarget};

const MAX_MOVE_ID: usize = 64;

/// The continuation's worktree path and the directories that hold it.
#[derive(Debug, Clone)]
pub(super) struct TargetPath {
    pub path: PathBuf,
    /// Ancestors under the repository root, outermost first.
    pub dirs: Vec<PathBuf>,
}

pub(super) fn resolve(target: &ContinuationTarget, root: &Path) -> ContinuationResult<TargetPath> {
    let id = &target.move_id;
    let id_ok = !id.is_empty()
        && id.len() <= MAX_MOVE_ID
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !id_ok {
        return Err(ContinuationError::InvalidTarget("move ID"));
    }
    let relative = Path::new(&target.worktree_dir);
    let mut dirs = Vec::new();
    let mut current = root.to_path_buf();
    for component in relative.components() {
        let Component::Normal(name) = component else {
            return Err(ContinuationError::InvalidTarget("worktree directory"));
        };
        current.push(name);
        dirs.push(current.clone());
    }
    if dirs.is_empty() {
        return Err(ContinuationError::InvalidTarget("worktree directory"));
    }
    Ok(TargetPath {
        path: current.join(format!("move-{id}")),
        dirs,
    })
}

/// Creates missing holding directories, refusing symlinks on the way.
/// Returns the directories it created, outermost first.
pub(super) async fn prepare_dirs(target: &TargetPath) -> ContinuationResult<Vec<PathBuf>> {
    let mut created = Vec::new();
    for dir in &target.dirs {
        match tokio::fs::symlink_metadata(dir).await {
            Ok(meta) if meta.is_dir() => continue,
            Ok(_) => return Err(ContinuationError::InvalidTarget("worktree directory")),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                tokio::fs::create_dir(dir).await?;
                created.push(dir.clone());
            }
            Err(error) => return Err(error.into()),
        }
    }
    Ok(created)
}

/// Removes directories [`prepare_dirs`] created, if they are still empty.
pub(super) async fn remove_created_dirs(created: &[PathBuf]) {
    for dir in created.iter().rev() {
        // Fails when the directory is no longer empty, which is the point.
        /* expected */
        let _ = tokio::fs::remove_dir(dir).await;
    }
}

pub(super) async fn exists(path: &Path) -> ContinuationResult<bool> {
    match tokio::fs::symlink_metadata(path).await {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
    }
}
