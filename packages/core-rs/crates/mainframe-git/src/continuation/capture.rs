//! Records a working tree as `HEAD`, an index tree and a working-tree tree,
//! using a copy of the index and the scratch object store, so the
//! repository's own index, objects and refs stay untouched.

use std::path::Path;

use super::exec::{MoveGit, split_nul};
use super::guard::{Attributes, reject_filtered_paths};
use super::left_out::{LeaveOut, LeftOut};
use super::repo::{RepoLayout, Scratch, head_commit, require_settled};
use super::submodules::reject_dirty_submodules;
use super::target::exists;
use super::{ContinuationError, ContinuationResult, MAX_CAPTURE_BYTES, arrived, worktrees};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Snapshot {
    pub head: String,
    pub index_tree: String,
    pub worktree_tree: String,
}

/// Captures `layout`'s working tree into `scratch`. Returns the snapshot, what
/// it left out and a runner whose writes land in the scratch store.
pub(super) async fn snapshot(
    git: &MoveGit,
    layout: &RepoLayout,
    scratch: &Scratch,
    leave_out: LeaveOut<'_>,
) -> ContinuationResult<(Snapshot, LeftOut, MoveGit)> {
    require_settled(git, layout).await?;
    let head = head_commit(git).await?;
    let redirect = scratch.borrow(layout).await?;
    copy_index(&layout.git_dir.join("index"), &redirect.index).await?;
    let staged = git.redirected(redirect);
    if !tokio::fs::try_exists(&layout.git_dir.join("index")).await? {
        staged.run(&["read-tree", "HEAD"], None).await?;
    }
    let left_out = LeftOut::find(&staged, &layout.root, leave_out).await?;
    let mut others = worktrees::excluded(git, layout).await?;
    others.extend(left_out.pathspecs());
    // Git compares racy files when it writes an index, which starts filters.
    reject_filters(&staged, &others).await?;
    let index_tree = write_tree(&staged).await?;
    unhide_edits(&staged, &layout.root).await?;
    arrived::track(&staged, layout).await?;
    left_out.untrack(&staged).await?;
    reject_dirty_submodules(git, &layout.root).await?;
    check_size(&staged, &layout.root, &others).await?;
    let add = with_paths(&["add", "--all", "--", "."], &others);
    staged.run(&add, None).await?;
    let worktree_tree = write_tree(&staged).await?;
    let snapshot = Snapshot {
        head,
        index_tree,
        worktree_tree,
    };
    Ok((snapshot, left_out, staged))
}

/// Keeps the index's own time. Git compares a file's contents only when the
/// file is not older than the index, so a later time would hide a fresh edit.
async fn copy_index(from: &Path, to: &Path) -> ContinuationResult<()> {
    let written = match tokio::fs::metadata(from).await {
        Ok(meta) => meta.modified()?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
    };
    tokio::fs::copy(from, to).await?;
    let copy = tokio::fs::File::options().write(true).open(to).await?;
    copy.into_std().await.set_modified(written)?;
    Ok(())
}

async fn write_tree(git: &MoveGit) -> ContinuationResult<String> {
    Ok(git.text(&["write-tree"]).await?.trim().to_string())
}

/// Clears the flags that make Git skip a file's edits, so the capture and the
/// review include them. A missing skip-worktree file is a sparse checkout's.
async fn unhide_edits(git: &MoveGit, root: &Path) -> ContinuationResult<()> {
    let (mut unchanged, mut skipped) = (Vec::new(), Vec::new());
    for entry in list(git, &["ls-files", "-v", "-z"]).await? {
        let Some((tag, path)) = entry.split_once(' ') else {
            continue;
        };
        if tag.eq_ignore_ascii_case("s") {
            if !exists(&root.join(path)).await? {
                continue;
            }
            skipped.extend(path.bytes().chain([0]));
        }
        if tag.starts_with(|c: char| c.is_ascii_lowercase()) {
            unchanged.extend(path.bytes().chain([0]));
        }
    }
    for (flag, paths) in [
        ("--no-assume-unchanged", unchanged),
        ("--no-skip-worktree", skipped),
    ] {
        if !paths.is_empty() {
            let clear = ["update-index", flag, "-z", "--stdin"];
            git.run(&clear, Some(paths)).await?;
        }
    }
    Ok(())
}

fn with_paths<'a>(args: &[&'a str], paths: &'a [String]) -> Vec<&'a str> {
    let paths = paths.iter().map(String::as_str);
    args.iter().copied().chain(paths).collect()
}

/// Refuses filtered paths before any filter program could run.
async fn reject_filters(git: &MoveGit, others: &[String]) -> ContinuationResult<()> {
    let all = ["ls-files", "-z", "-c", "-o", "--exclude-standard", "--"];
    let all = list(git, &with_paths(&all, others)).await?;
    reject_filtered_paths(git, &all, Attributes::WorkingTree).await
}

/// Bounds the bytes `git add` would hash.
async fn check_size(git: &MoveGit, root: &Path, others: &[String]) -> ContinuationResult<()> {
    let changed = ["ls-files", "-z", "-m", "-o", "--exclude-standard", "--"];
    let changed = list(git, &with_paths(&changed, others)).await?;
    let mut bytes = 0u64;
    for path in &changed {
        if let Ok(meta) = tokio::fs::symlink_metadata(root.join(path)).await {
            bytes = bytes.saturating_add(meta.len());
        }
    }
    if bytes > MAX_CAPTURE_BYTES {
        return Err(ContinuationError::CaptureTooLarge {
            bytes,
            limit: MAX_CAPTURE_BYTES,
        });
    }
    Ok(())
}

pub(super) async fn list(git: &MoveGit, args: &[&str]) -> ContinuationResult<Vec<String>> {
    Ok(split_nul(&git.run(args, None).await?))
}

/// Writes the index and working-tree commits on top of `HEAD`. They use a
/// fixed identity and date, so the same snapshot always yields the same IDs.
pub(super) async fn commit_snapshot(
    staged: &MoveGit,
    snapshot: &Snapshot,
) -> ContinuationResult<(String, String)> {
    let fixed = staged.with_fixed_identity();
    let index_commit = commit_tree(&fixed, &snapshot.index_tree, &snapshot.head, "index").await?;
    let worktree_commit = commit_tree(
        &fixed,
        &snapshot.worktree_tree,
        &index_commit,
        "working tree",
    )
    .await?;
    Ok((index_commit, worktree_commit))
}

async fn commit_tree(
    git: &MoveGit,
    tree: &str,
    parent: &str,
    label: &str,
) -> ContinuationResult<String> {
    let message = format!("Mainframe continuation {label}");
    let out = git
        .text(&[
            "commit-tree",
            "--no-gpg-sign",
            tree,
            "-p",
            parent,
            "-m",
            &message,
        ])
        .await?;
    Ok(out.trim().to_string())
}
