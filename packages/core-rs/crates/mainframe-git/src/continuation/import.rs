//! The destination side: check and import a continuation once into a new
//! detached worktree, report whether one exists, and discard it.

use std::path::{Path, PathBuf};

use super::capture::snapshot;
use super::exec::MoveGit;
use super::left_out::LeaveOut;
use super::receive::receive;
use super::repo::{RepoLayout, Scratch, inspect};
use super::review::manifest_fingerprint;
use super::target::{TargetPath, exists, prepare_dirs, remove_created_dirs, resolve};
use super::{
    ContinuationError, ContinuationManifest, ContinuationPayload, ContinuationResult,
    ContinuationStatus, ContinuationTarget, FORMAT_VERSION, ImportedContinuation,
    MAX_PAYLOAD_BYTES, arrived,
};
use crate::project_lock::acquire_project_lock;

/// In the worktree's admin directory: [`IMPORTING`] until the import is
/// verified, then the fingerprint and `HEAD`.
const MARKER: &str = "mainframe-continuation";
const IMPORTING: &str = "importing";

/// A destination repository and the continuation path inside it.
pub(super) struct Destination {
    pub(super) scratch: Scratch,
    pub(super) git: MoveGit,
    pub(super) layout: RepoLayout,
    pub(super) place: TargetPath,
}

pub(super) async fn open(target: &ContinuationTarget) -> ContinuationResult<Destination> {
    let scratch = Scratch::new()?;
    let git = MoveGit::new(&target.repo_root, &scratch.hooks());
    let layout = inspect(&git, &target.repo_root).await?;
    let place = resolve(target, &layout.root)?;
    Ok(Destination {
        scratch,
        git,
        layout,
        place,
    })
}

/// Imports `payload` once into `<repo_root>/<worktree_dir>/move-<move_id>`,
/// detached at the source `HEAD` with its index and working tree. Fails with
/// [`ContinuationError::TargetExists`] when that path is taken, and removes
/// only what this call created when any step fails.
pub async fn import_continuation(
    target: &ContinuationTarget,
    payload: &ContinuationPayload,
    expected_fingerprint: &str,
) -> ContinuationResult<ImportedContinuation> {
    let manifest = &payload.manifest;
    check_manifest(payload, expected_fingerprint)?;
    let dest = open(target).await?;
    if dest.layout.object_format != manifest.object_format {
        return Err(ContinuationError::ObjectFormatMismatch);
    }
    let _guard = acquire_project_lock(&dest.layout.common_dir.to_string_lossy()).await;
    if exists(&dest.place.path).await? {
        return Err(ContinuationError::TargetExists(dest.place.path.clone()));
    }
    dest.scratch.init(&manifest.object_format).await?;
    let scratch = dest
        .git
        .redirected(dest.scratch.borrow(&dest.layout).await?);
    receive(&dest.git, &scratch, payload).await?;
    let created = prepare_dirs(&dest.place).await?;
    let result = build_worktree(&dest, manifest).await;
    if result.is_err() {
        remove_created_dirs(&created).await;
    }
    result
}

fn check_manifest(payload: &ContinuationPayload, expected: &str) -> ContinuationResult<()> {
    let manifest = &payload.manifest;
    if payload.bundle.bytes() > MAX_PAYLOAD_BYTES as u64 {
        return Err(ContinuationError::PayloadTooLarge {
            limit: MAX_PAYLOAD_BYTES,
        });
    }
    if manifest.version != FORMAT_VERSION {
        return Err(ContinuationError::InvalidPayload("unknown version".into()));
    }
    if manifest_fingerprint(manifest) != manifest.fingerprint || manifest.fingerprint != expected {
        return Err(ContinuationError::FingerprintMismatch);
    }
    Ok(())
}

async fn build_worktree(
    dest: &Destination,
    manifest: &ContinuationManifest,
) -> ContinuationResult<ImportedContinuation> {
    let path = &dest.place.path;
    let path_arg = path.to_string_lossy();
    let add = [
        "worktree",
        "add",
        // Git still lists the path after someone deleted the folder by hand.
        "--force",
        "--quiet",
        "--detach",
        "--no-checkout",
        &path_arg,
        &manifest.head,
    ];
    dest.git.run(&add, None).await?;
    let result = populate(dest, manifest).await;
    if result.is_err() {
        remove_worktree(dest, path).await;
    }
    result
}

async fn populate(
    dest: &Destination,
    manifest: &ContinuationManifest,
) -> ContinuationResult<ImportedContinuation> {
    let path = &dest.place.path;
    let wt = dest.git.at(path);
    let layout = inspect(&wt, path).await?;
    tokio::fs::write(layout.git_dir.join(MARKER), IMPORTING).await?;
    wt.run(
        &["read-tree", "--reset", "-u", &manifest.worktree_commit],
        None,
    )
    .await?;
    wt.run(&["read-tree", &manifest.index_commit], None).await?;
    // Exits 1 when the working tree differs from the index, which unstaged edits do.
    /* expected */
    let _ = wt.run(&["update-index", "-q", "--refresh"], None).await;
    arrived::record(
        &wt,
        &layout,
        &manifest.index_commit,
        &manifest.worktree_commit,
    )
    .await?;
    let (actual, _, _) = snapshot(&wt, &layout, &dest.scratch, LeaveOut::NOTHING).await?;
    let matches = actual.head == manifest.head
        && actual.index_tree == manifest.index_tree
        && actual.worktree_tree == manifest.worktree_tree;
    if !matches {
        return Err(ContinuationError::InvalidPayload(
            "imported files differ".into(),
        ));
    }
    let marker = format!("{} {}\n", manifest.fingerprint, manifest.head);
    tokio::fs::write(layout.git_dir.join(MARKER), marker).await?;
    Ok(ImportedContinuation {
        worktree_path: path.clone(),
        head: manifest.head.clone(),
        fingerprint: manifest.fingerprint.clone(),
    })
}

/// Removes the worktree at `path` and its admin directory, nothing else.
async fn remove_worktree(dest: &Destination, path: &Path) {
    let path_arg = path.to_string_lossy();
    let removed = dest
        .git
        .run(
            &["worktree", "remove", "--force", "--force", &path_arg],
            None,
        )
        .await;
    if removed.is_err() {
        tracing::warn!(path = %path.display(), "continuation worktree removal failed");
    }
}

/// The admin directory of the worktree at `path`, if it belongs to `dest`'s repository.
pub(super) async fn owned_admin_dir(dest: &Destination) -> ContinuationResult<Option<PathBuf>> {
    let wt = dest.git.at(&dest.place.path);
    let Ok(out) = wt
        .text(&[
            "rev-parse",
            "--path-format=absolute",
            "--show-toplevel",
            "--git-dir",
            "--git-common-dir",
        ])
        .await
    else {
        return Ok(None);
    };
    let lines: Vec<&str> = out.lines().collect();
    let [top, git_dir, common] = lines[..] else {
        return Ok(None);
    };
    let path = tokio::fs::canonicalize(&dest.place.path).await?;
    let same_top = tokio::fs::canonicalize(top).await? == path;
    let same_repo = tokio::fs::canonicalize(common).await?
        == tokio::fs::canonicalize(&dest.layout.common_dir).await?;
    Ok((same_top && same_repo).then(|| PathBuf::from(git_dir)))
}

/// Whether the continuation for `target` exists, and whether it finished importing.
pub async fn continuation_status(
    target: &ContinuationTarget,
    fingerprint: &str,
) -> ContinuationResult<ContinuationStatus> {
    let dest = open(target).await?;
    let _guard = acquire_project_lock(&dest.layout.common_dir.to_string_lossy()).await;
    let path = dest.place.path.clone();
    if !exists(&path).await? {
        return Ok(ContinuationStatus::Absent);
    }
    let admin = owned_admin_dir(&dest)
        .await?
        .ok_or_else(|| ContinuationError::TargetExists(path.clone()))?;
    let marker = tokio::fs::read_to_string(admin.join(MARKER))
        .await
        .unwrap_or_default();
    match marker.trim().split_once(' ') {
        Some((found, head)) if found == fingerprint => {
            Ok(ContinuationStatus::Ready(ImportedContinuation {
                worktree_path: path,
                head: head.to_string(),
                fingerprint: fingerprint.to_string(),
            }))
        }
        _ => Ok(ContinuationStatus::Incomplete {
            worktree_path: path,
        }),
    }
}

/// Removes the continuation worktree for `target`, also one an interrupted
/// import left behind. Refuses a path that is not a worktree of the
/// destination repository; succeeds when nothing is there.
pub async fn discard_continuation(
    target: &ContinuationTarget,
    base: &str,
    expected: &str,
) -> ContinuationResult<()> {
    let dest = open(target).await?;
    let _guard = acquire_project_lock(&dest.layout.common_dir.to_string_lossy()).await;
    if !exists(&dest.place.path).await? {
        return Ok(());
    }
    let path = &dest.place.path;
    let Some(admin) = owned_admin_dir(&dest).await? else {
        // Git creates the folder before it links it; only an empty one goes.
        return tokio::fs::remove_dir(path)
            .await
            .map_err(|_| ContinuationError::TargetExists(path.clone()));
    };
    let marker = match tokio::fs::read_to_string(admin.join(MARKER)).await {
        Ok(marker) => marker,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(error.into()),
    };
    // Only a finished import's marker names a fingerprint and a `HEAD`.
    if marker.contains(' ') {
        require_untouched(&dest, &marker, base, expected).await?;
    }
    let path_arg = path.to_string_lossy();
    let remove = ["worktree", "remove", "--force", "--force", &path_arg];
    dest.git.run(&remove, None).await?;
    Ok(())
}

/// Fails unless the finished import still holds exactly what arrived.
async fn require_untouched(
    dest: &Destination,
    marker: &str,
    base: &str,
    expected: &str,
) -> ContinuationResult<()> {
    let wt = dest.git.at(&dest.place.path);
    let layout = inspect(&wt, &dest.place.path).await?;
    dest.scratch.init(&layout.object_format).await?;
    let (state, _, staged) = snapshot(&wt, &layout, &dest.scratch, LeaveOut::NOTHING).await?;
    if marker.trim() != format!("{expected} {}", state.head)
        || super::review::fingerprint(&layout.object_format, base, &state) != expected
        || super::review::ignored(&staged).await?.total > 0
        || super::review::branch(&wt).await.is_some()
    {
        return Err(ContinuationError::SourceChanged);
    }
    Ok(())
}
