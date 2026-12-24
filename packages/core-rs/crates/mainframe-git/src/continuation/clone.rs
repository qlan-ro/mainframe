//! Clones a project a worker does not have yet, with that worker's own
//! sign-in. The clone is built beside its folder and takes its place when it
//! is complete, so a failed or cancelled one leaves the folder as it was.

use std::path::{Component, Path, PathBuf};

use mainframe_types::session_move::{ClonePhase, CloneProgress, GitRemoteFailure};

use super::network::{Finished, GitNetwork, run};
use super::remote::RemoteAddress;
use super::repo::Scratch;
use super::{ContinuationError, ContinuationResult};
use crate::project_lock::acquire_project_lock;

const PARTIAL_PREFIX: &str = ".mainframe-clone-";

#[derive(Debug, Clone)]
pub struct CloneRequest {
    /// Names the partial clone: ASCII letters, digits, `-` and `_`.
    pub id: String,
    pub remote: RemoteAddress,
    pub folder: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloneOutcome {
    Cloned,
    Failed(GitRemoteFailure),
    Cancelled,
}

/// The absolute folder `named` stands for. A leading `~/` is this worker's home.
pub fn clone_folder(named: &str, home: Option<&Path>) -> ContinuationResult<PathBuf> {
    const INVALID: ContinuationError =
        ContinuationError::InvalidTarget("name a full path without “..”");
    let path = match (named.strip_prefix("~/"), home) {
        (Some(rest), Some(home)) => home.join(rest),
        _ => PathBuf::from(named),
    };
    let climbs = path.components().any(|part| part == Component::ParentDir);
    if !path.is_absolute()
        || climbs
        || path.file_name().is_none()
        || named.chars().any(char::is_control)
    {
        return Err(INVALID);
    }
    Ok(path.components().collect())
}

/// Clones `request.remote` into `request.folder`, which must be missing or
/// empty. Resolving `cancel` stops it.
pub async fn clone_repository(
    network: &GitNetwork,
    request: &CloneRequest,
    cancel: impl Future<Output = ()>,
    on_progress: impl Fn(CloneProgress),
) -> CloneOutcome {
    if let Some(failure) = occupied(&request.folder).await {
        return CloneOutcome::Failed(failure);
    }
    let Some(parent) = request.folder.parent() else {
        return CloneOutcome::Failed(GitRemoteFailure::FolderUnavailable);
    };
    let created = match create_parents(parent).await {
        Ok(created) => created,
        Err(_) => return CloneOutcome::Failed(GitRemoteFailure::FolderUnavailable),
    };
    let partial = parent.join(format!("{PARTIAL_PREFIX}{}", request.id));
    let outcome = build(network, request, &partial, cancel, on_progress).await;
    if outcome != CloneOutcome::Cloned {
        clean_up(&partial, &created).await;
    }
    outcome
}

async fn occupied(folder: &Path) -> Option<GitRemoteFailure> {
    match tokio::fs::symlink_metadata(folder).await {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Ok(meta) if meta.is_dir() => match tokio::fs::read_dir(folder).await {
            Ok(mut entries) => match entries.next_entry().await {
                Ok(None) => None,
                Ok(Some(_)) => Some(GitRemoteFailure::FolderNotEmpty),
                Err(_) => Some(GitRemoteFailure::FolderUnavailable),
            },
            Err(_) => Some(GitRemoteFailure::FolderUnavailable),
        },
        _ => Some(GitRemoteFailure::FolderUnavailable),
    }
}

/// Creates the missing folders above the clone and returns them, outermost first.
async fn create_parents(parent: &Path) -> std::io::Result<Vec<PathBuf>> {
    let mut missing = Vec::new();
    for folder in parent.ancestors() {
        if tokio::fs::try_exists(folder).await? {
            break;
        }
        missing.push(folder.to_path_buf());
    }
    missing.reverse();
    tokio::fs::create_dir_all(parent).await?;
    Ok(missing)
}

async fn clean_up(partial: &Path, created: &[PathBuf]) {
    match tokio::fs::remove_dir_all(partial).await {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            tracing::warn!(error = %error, "partial clone not removed");
        }
        _ => {}
    }
    for folder in created.iter().rev() {
        // Fails when something else now uses the folder, which keeps it.
        /* expected */
        let _ = tokio::fs::remove_dir(folder).await;
    }
}

/// Creates the folder a clone is built in, and removes those of clones that a
/// stopped worker left beside it. The returned lock marks the clone as running.
async fn claim(parent: &Path, partial: &Path) -> std::io::Result<std::fs::File> {
    // Guards the new folder until it is locked. A pull can hold `parent`'s own key.
    let key = parent.join(PARTIAL_PREFIX);
    let _guard = acquire_project_lock(&key.to_string_lossy()).await;
    remove_abandoned(parent).await;
    tokio::fs::create_dir(partial).await?;
    let folder = tokio::fs::File::open(partial).await?.into_std().await;
    if let Err(error) = folder.try_lock() {
        tracing::warn!(error = %error, "partial clone not locked");
    }
    Ok(folder)
}

async fn remove_abandoned(parent: &Path) {
    let Ok(mut entries) = tokio::fs::read_dir(parent).await else {
        return;
    };
    while let Ok(Some(entry)) = entries.next_entry().await {
        if is_abandoned(&entry).await {
            clean_up(&entry.path(), &[]).await;
        }
    }
}

/// The system releases a clone's lock when its worker stops, even in a crash.
async fn is_abandoned(entry: &tokio::fs::DirEntry) -> bool {
    let name = entry.file_name();
    if !name.to_string_lossy().starts_with(PARTIAL_PREFIX)
        || !entry.file_type().await.is_ok_and(|kind| kind.is_dir())
    {
        return false;
    }
    match tokio::fs::File::open(entry.path()).await {
        Ok(folder) => folder.into_std().await.try_lock().is_ok(),
        Err(_) => false,
    }
}

const CLONE_CONFIG: &[&str] = &[
    "protocol.allow=never",
    "protocol.https.allow=always",
    "protocol.ssh.allow=always",
    "submodule.recurse=false",
];

async fn build(
    network: &GitNetwork,
    request: &CloneRequest,
    partial: &Path,
    cancel: impl Future<Output = ()>,
    on_progress: impl Fn(CloneProgress),
) -> CloneOutcome {
    let failed = CloneOutcome::Failed(GitRemoteFailure::Failed);
    let (Ok(scratch), Some(parent)) = (Scratch::new(), partial.parent()) else {
        return failed;
    };
    let Ok(_running) = claim(parent, partial).await else {
        return CloneOutcome::Failed(GitRemoteFailure::FolderUnavailable);
    };
    let mut cmd = network
        .command(parent, &scratch.hooks(), CLONE_CONFIG)
        .await;
    cmd.args(["clone", "--progress", "--no-recurse-submodules", "--"])
        .arg(request.remote.as_str())
        .arg(partial);
    let finished = run(cmd, cancel, |line| {
        if let Some(progress) = parse_progress(line) {
            on_progress(progress);
        }
    });
    match finished.await {
        Ok(Finished::Succeeded) => put_in_place(partial, &request.folder).await,
        Ok(Finished::Failed(reason)) => CloneOutcome::Failed(reason),
        Ok(Finished::Stopped) => CloneOutcome::Cancelled,
        Err(error) => {
            tracing::warn!(error = %error, "clone could not run");
            failed
        }
    }
}

/// Removing the empty folder first refuses one that gained a file meanwhile.
async fn put_in_place(partial: &Path, folder: &Path) -> CloneOutcome {
    if let Err(error) = tokio::fs::remove_dir(folder).await
        && error.kind() != std::io::ErrorKind::NotFound
    {
        return CloneOutcome::Failed(GitRemoteFailure::FolderNotEmpty);
    }
    match tokio::fs::rename(partial, folder).await {
        Ok(()) => CloneOutcome::Cloned,
        Err(_) => CloneOutcome::Failed(GitRemoteFailure::FolderUnavailable),
    }
}

fn parse_progress(line: &str) -> Option<CloneProgress> {
    let (label, rest) = line.split_once(':')?;
    let phase = match label.trim() {
        "Receiving objects" => ClonePhase::Receiving,
        "Resolving deltas" => ClonePhase::Resolving,
        "Updating files" => ClonePhase::CheckingOut,
        _ => return None,
    };
    let percent = rest
        .split_once('%')
        .and_then(|(number, _)| number.trim().parse().ok());
    Some(CloneProgress { phase, percent })
}

#[cfg(test)]
#[path = "clone_tests.rs"]
mod tests;
