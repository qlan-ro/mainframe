//! What a worktree removal would take along that `git status` does not report.

use std::path::{Path, PathBuf};

use mainframe_git::GitTimeout;

use super::safe_remove::RemovalLoss;
use super::worktree::run_worktree_git;

pub(super) async fn hazards(worktree_path: &str) -> Vec<RemovalLoss> {
    let mut found = index_hazards(worktree_path).await;
    found.extend(registry_hazards(worktree_path).await);
    found.extend(git_dir_hazards(worktree_path).await);
    found
}

// Explicit flags: `status.showUntrackedFiles=no` would hide untracked files. Every ignored
// file is listed so git descends into ignored folders and stops at any repository inside them.
pub(super) const STATUS_ARGS: [&str; 6] = [
    "status",
    "--porcelain",
    "-z",
    "--untracked-files=all",
    "--ignored=traditional",
    "--ignore-submodules=none",
];

/// `git ls-files` with each entry's tag, mode, object ID and stage.
pub(super) const INDEX_ARGS: [&str; 4] = ["ls-files", "-v", "--stage", "-z"];

/// HEAD and the per-worktree refs, which are deleted with the worktree.
pub(super) const OWN_REFS: [&str; 3] = ["HEAD", "--glob=refs/worktree/*", "--glob=refs/bisect/*"];

/// Whether an `INDEX_ARGS` tag marks an entry whose edits `git status` hides:
/// lowercase for `assume-unchanged`, `S` for `skip-worktree`.
pub(super) fn hidden_from_status(stage: &str) -> bool {
    stage.starts_with(|tag: char| tag.is_ascii_lowercase() || tag == 'S')
}

/// `STATUS_ARGS` entries as `(code, path)`, without the source path a rename or
/// copy adds. `None` for an entry too short to hold its code.
pub(super) fn status_entries(listing: &str) -> impl Iterator<Item = Option<(&str, &str)>> {
    let mut entries = listing.split('\0').filter(|entry| !entry.is_empty());
    std::iter::from_fn(move || {
        let parsed = entries.next()?.split_at_checked(3);
        if parsed.is_some_and(|(code, _)| code.contains(['R', 'C'])) {
            entries.next();
        }
        Some(parsed)
    })
}

/// What `git status` reports, with the repositories inside untracked or ignored
/// folders, whose own history and edits `git status` cannot see. `None` when git could not tell.
pub(super) async fn status_losses(worktree_path: &str) -> Option<Vec<RemovalLoss>> {
    let listing = match run_worktree_git(&STATUS_ARGS, worktree_path, GitTimeout::Default).await {
        Ok(listing) => listing,
        Err(error) => {
            tracing::warn!(%error, path = %worktree_path, "could not read the worktree's status; leaving it in place");
            return None;
        }
    };
    let mut changes = 0;
    let mut found = Vec::new();
    for entry in status_entries(&listing) {
        let (code, path) = entry?;
        // With every untracked and ignored file listed, only a repository git stops at ends in `/`.
        if matches!(code, "!! " | "?? ")
            && let Some(repository) = path.strip_suffix('/')
        {
            let inside = Path::new(worktree_path).join(repository);
            found.push(RemovalLoss::NestedRepository(
                inside.to_string_lossy().into_owned(),
            ));
        }
        if code != "!! " {
            changes += 1;
        }
    }
    if changes > 0 {
        found.insert(0, RemovalLoss::UncommittedChanges(changes));
    }
    Some(found)
}

/// Drops a nested repository that is also listed as a nested worktree, so it is named once.
pub(super) async fn name_nested_worktrees_once(found: &mut Vec<RemovalLoss>) {
    let mut listed = Vec::new();
    for loss in found.iter() {
        if let RemovalLoss::NestedWorktree(path) = loss {
            listed.push(resolved(path).await);
        }
    }
    let mut kept = Vec::with_capacity(found.len());
    for loss in found.drain(..) {
        if let RemovalLoss::NestedRepository(path) = &loss
            && listed.contains(&resolved(path).await)
        {
            continue;
        }
        kept.push(loss);
    }
    *found = kept;
}

/// `path` with links resolved, or as given when it cannot be.
pub(super) async fn resolved(path: &str) -> PathBuf {
    tokio::fs::canonicalize(path)
        .await
        .unwrap_or_else(|_| PathBuf::from(path))
}

// A deinitialised submodule's repository stays in `modules`; the other two hold a paused rebase.
const OWN_GIT_STATE: [&str; 3] = ["modules", "rebase-merge", "rebase-apply"];

/// State in the worktree's own git directory, which is deleted with it.
async fn git_dir_hazards(worktree_path: &str) -> Vec<RemovalLoss> {
    let mut args = vec!["rev-parse"];
    for name in OWN_GIT_STATE {
        args.extend(["--git-path", name]);
    }
    let Ok(paths) = run_worktree_git(&args, worktree_path, GitTimeout::Default).await else {
        return vec![RemovalLoss::Unreadable];
    };
    let mut found = Vec::new();
    for (name, path) in OWN_GIT_STATE.iter().zip(paths.lines()) {
        let state = Path::new(worktree_path).join(path.trim());
        if tokio::fs::symlink_metadata(&state).await.is_ok() {
            found.push(match *name {
                "modules" => RemovalLoss::Submodules,
                _ => RemovalLoss::PausedRebase,
            });
        }
    }
    found
}

/// Index entries whose state on disk `git status` skips: hidden edits and populated submodules.
async fn index_hazards(worktree_path: &str) -> Vec<RemovalLoss> {
    let Ok(files) = run_worktree_git(&INDEX_ARGS, worktree_path, GitTimeout::Default).await else {
        return vec![RemovalLoss::Unreadable];
    };
    let mut found = Vec::new();
    for entry in files.split('\0') {
        let Some((stage, file)) = entry.split_once('\t') else {
            continue;
        };
        let on_disk = Path::new(worktree_path).join(file);
        if hidden_from_status(stage) && tokio::fs::symlink_metadata(&on_disk).await.is_ok() {
            found.push(RemovalLoss::HiddenEdits);
        }
        let gitlink = stage
            .get(2..)
            .is_some_and(|mode| mode.starts_with("160000 "));
        // `git status` reports nothing inside a submodule's directory, populated or not.
        if gitlink && has_entries(&on_disk).await {
            found.push(RemovalLoss::Submodules);
        }
    }
    found
}

async fn has_entries(dir: &Path) -> bool {
    match tokio::fs::read_dir(dir).await {
        Ok(mut entries) => matches!(entries.next_entry().await, Ok(Some(_))),
        Err(_) => false,
    }
}

/// The worktree's lock, and other worktrees whose directories are inside it.
async fn registry_hazards(worktree_path: &str) -> Vec<RemovalLoss> {
    let list = ["worktree", "list", "--porcelain"];
    let Ok(listing) = run_worktree_git(&list, worktree_path, GitTimeout::Default).await else {
        return vec![RemovalLoss::Unreadable];
    };
    let root = resolved(worktree_path).await;
    let mut found = Vec::new();
    for entry in listing.split("\n\n") {
        let mut lines = entry.lines();
        let Some(path) = lines.next().and_then(|line| line.strip_prefix("worktree ")) else {
            continue;
        };
        // Resolved: git lists the spelling a worktree was added under, which can differ in case.
        let listed = resolved(path).await;
        if listed == root {
            if lines.any(|line| line == "locked" || line.starts_with("locked ")) {
                found.push(RemovalLoss::Locked);
            }
        } else if listed.starts_with(&root) {
            found.push(RemovalLoss::NestedWorktree(path.to_string()));
        }
    }
    found
}

#[cfg(test)]
#[path = "removal_hazards_tests.rs"]
mod tests;
