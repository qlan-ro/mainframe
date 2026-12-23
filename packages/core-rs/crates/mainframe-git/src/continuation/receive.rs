//! Checks an incoming bundle and fetches its objects into the destination
//! without writing any ref or `FETCH_HEAD`.

use super::bundle::read_header;
use super::capture::list;
use super::exec::{MoveGit, is_exit_one};
use super::guard::{Attributes, reject_filtered_paths, reject_special_entries};
use super::{ContinuationError, ContinuationManifest, ContinuationPayload, ContinuationResult};

pub(super) const BUNDLE_REF: &str = "refs/mainframe/continuation";

fn invalid(reason: &str) -> ContinuationError {
    ContinuationError::InvalidPayload(reason.to_string())
}

/// Checks the bundle, fetches its objects, then checks the commit chain and
/// the content rules. `scratch` sees the same objects through an index of its own.
pub(super) async fn receive(
    git: &MoveGit,
    scratch: &MoveGit,
    payload: &ContinuationPayload,
) -> ContinuationResult<()> {
    let manifest = &payload.manifest;
    let header = read_header(payload.bundle.path()).await?;
    let expected_ref = (manifest.worktree_commit.clone(), BUNDLE_REF.to_string());
    if !header.prerequisites.contains(&manifest.base) || header.refs != [expected_ref] {
        return Err(invalid("unexpected bundle contents"));
    }
    fetch(git, &payload.bundle.path().to_string_lossy()).await?;
    check_prerequisites(git, &manifest.base, &header.prerequisites).await?;
    check_chain(git, manifest).await?;
    check_content(git, scratch, manifest).await
}

async fn fetch(git: &MoveGit, file: &str) -> ContinuationResult<()> {
    if let Err(error) = git.run(&["bundle", "verify", file], None).await {
        return Err(if error.stderr().contains("prerequisite") {
            ContinuationError::NoCommonAncestor
        } else {
            invalid(error.stderr().trim())
        });
    }
    let args = [
        "fetch",
        "--quiet",
        "--no-write-fetch-head",
        "--no-tags",
        "--no-recurse-submodules",
        "--no-auto-gc",
        file,
        BUNDLE_REF,
    ];
    git.run(&args, None).await?;
    Ok(())
}

/// History that merged the base branch also needs older commits, each of them
/// behind `base`.
async fn check_prerequisites(
    git: &MoveGit,
    base: &str,
    prerequisites: &[String],
) -> ContinuationResult<()> {
    for commit in prerequisites.iter().filter(|commit| *commit != base) {
        let ancestor = ["merge-base", "--is-ancestor", commit, base];
        match git.run(&ancestor, None).await {
            Ok(_) => {}
            Err(error) if is_exit_one(&error) => {
                return Err(invalid("unexpected bundle contents"));
            }
            Err(error) => return Err(error.into()),
        }
    }
    Ok(())
}

async fn check_content(
    git: &MoveGit,
    scratch: &MoveGit,
    manifest: &ContinuationManifest,
) -> ContinuationResult<()> {
    let trees = [
        &manifest.head,
        &manifest.index_tree,
        &manifest.worktree_tree,
    ];
    for tree in trees {
        reject_special_entries(git, &manifest.base, tree).await?;
    }
    let mut paths = Vec::new();
    for commit in [&manifest.worktree_commit, &manifest.index_commit] {
        paths.extend(list(git, &["ls-tree", "-r", "-z", "--name-only", commit]).await?);
    }
    // `check-attr --source` would read the commit directly, but needs Git 2.40.
    scratch
        .run(&["read-tree", &manifest.worktree_commit], None)
        .await?;
    reject_filtered_paths(scratch, &paths, Attributes::Index).await
}

/// The working-tree commit's parent is the index commit, whose parent is `HEAD`.
async fn check_chain(git: &MoveGit, manifest: &ContinuationManifest) -> ContinuationResult<()> {
    let links = [
        (
            &manifest.worktree_commit,
            &manifest.index_commit,
            &manifest.worktree_tree,
        ),
        (&manifest.index_commit, &manifest.head, &manifest.index_tree),
    ];
    for (commit, parent, tree) in links {
        let parents = git
            .text(&["rev-list", "--parents", "-n", "1", commit])
            .await?;
        let tree_arg = format!("{commit}^{{tree}}");
        let actual_tree = git.text(&["rev-parse", "--verify", &tree_arg]).await?;
        if parents.trim() != format!("{commit} {parent}") || actual_tree.trim() != tree.as_str() {
            return Err(invalid("unexpected commit chain"));
        }
    }
    Ok(())
}
