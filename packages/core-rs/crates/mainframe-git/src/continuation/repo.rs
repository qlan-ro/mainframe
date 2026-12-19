//! Repository checks shared by both sides, and the per-operation scratch
//! space: a bare repository whose object store receives every object a
//! capture writes, borrowing the real repository's objects as an alternate.

use std::path::{Path, PathBuf};

use super::exec::{MoveGit, ObjectRedirect, is_exit_one};
use super::{ContinuationError, ContinuationResult};

/// A working tree's Git directories, resolved to absolute paths.
#[derive(Debug, Clone)]
pub(super) struct RepoLayout {
    pub root: PathBuf,
    pub git_dir: PathBuf,
    pub common_dir: PathBuf,
    pub object_format: String,
}

impl RepoLayout {
    pub fn objects(&self) -> PathBuf {
        self.common_dir.join("objects")
    }
}

const IN_PROGRESS: &[(&str, &str)] = &[
    ("MERGE_HEAD", "merge"),
    ("CHERRY_PICK_HEAD", "cherry-pick"),
    ("REVERT_HEAD", "revert"),
    ("rebase-merge", "rebase"),
    ("rebase-apply", "rebase or am"),
    ("BISECT_LOG", "bisect"),
    ("sequencer", "sequencer"),
];

/// Resolves `root` and refuses bare, shallow, partial and non-top-level checkouts.
pub(super) async fn inspect(git: &MoveGit, root: &Path) -> ContinuationResult<RepoLayout> {
    let not_root = || ContinuationError::NotRepositoryRoot(root.to_path_buf());
    let out = git
        .text(&[
            "rev-parse",
            "--is-bare-repository",
            "--is-shallow-repository",
            "--show-object-format",
            "--path-format=absolute",
            "--show-toplevel",
            "--git-dir",
            "--git-common-dir",
        ])
        .await
        .map_err(|_| not_root())?;
    let lines: Vec<&str> = out.lines().collect();
    let [bare, shallow, format, top, git_dir, common] = lines[..] else {
        return Err(not_root());
    };
    if bare == "true" {
        return Err(ContinuationError::UnsupportedRepository("bare repository"));
    }
    if shallow == "true" {
        return Err(ContinuationError::UnsupportedRepository("shallow clone"));
    }
    let root = tokio::fs::canonicalize(root)
        .await
        .map_err(|_| not_root())?;
    if tokio::fs::canonicalize(top).await? != root {
        return Err(not_root());
    }
    reject_partial_clone(git).await?;
    Ok(RepoLayout {
        root,
        git_dir: PathBuf::from(git_dir),
        common_dir: PathBuf::from(common),
        object_format: format.to_string(),
    })
}

async fn reject_partial_clone(git: &MoveGit) -> ContinuationResult<()> {
    let found = git
        .text(&[
            "config",
            "--get-regexp",
            r"^(extensions\.partialclone|remote\..*\.promisor)$",
        ])
        .await;
    match found {
        Ok(_) => Err(ContinuationError::UnsupportedRepository("partial clone")),
        Err(error) if is_exit_one(&error) => Ok(()),
        Err(error) => Err(error.into()),
    }
}

/// Refuses a checkout mid-merge, rebase, cherry-pick, revert or bisect, or with conflicts.
pub(super) async fn require_settled(git: &MoveGit, layout: &RepoLayout) -> ContinuationResult<()> {
    for (marker, operation) in IN_PROGRESS {
        if tokio::fs::try_exists(layout.git_dir.join(marker)).await? {
            return Err(ContinuationError::OperationInProgress(operation));
        }
    }
    if !git.run(&["ls-files", "-u", "-z"], None).await?.is_empty() {
        return Err(ContinuationError::UnmergedPaths);
    }
    Ok(())
}

pub(super) async fn head_commit(git: &MoveGit) -> ContinuationResult<String> {
    let out = git
        .text(&["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])
        .await
        .map_err(|_| ContinuationError::NoCommit)?;
    Ok(out.trim().to_string())
}

/// Temporary space for one operation, removed on drop.
pub(super) struct Scratch {
    dir: tempfile::TempDir,
    pub repo: PathBuf,
}

impl Scratch {
    pub fn new() -> ContinuationResult<Self> {
        let dir = tempfile::Builder::new()
            .prefix("mainframe-continuation-")
            .tempdir()?;
        let repo = dir.path().join("scratch.git");
        Ok(Self { dir, repo })
    }

    /// Creates the bare scratch repository in `object_format`.
    pub async fn init(&self, object_format: &str) -> ContinuationResult<()> {
        let format = format!("--object-format={object_format}");
        MoveGit::new(self.dir.path(), &self.hooks())
            .run(
                &[
                    "init",
                    "--quiet",
                    "--bare",
                    "--template=",
                    &format,
                    "scratch.git",
                ],
                None,
            )
            .await?;
        Ok(())
    }

    /// A path with no hooks in it, for `core.hooksPath`.
    pub fn hooks(&self) -> PathBuf {
        self.dir.path().join("hooks")
    }

    pub fn path(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    /// Lets the scratch repository read `layout`'s objects, and redirects
    /// writes from `layout`'s working tree into the scratch store.
    pub async fn borrow(&self, layout: &RepoLayout) -> ContinuationResult<ObjectRedirect> {
        let alternates = self.repo.join("objects/info/alternates");
        tokio::fs::write(&alternates, format!("{}\n", layout.objects().display())).await?;
        Ok(ObjectRedirect {
            objects: self.repo.join("objects"),
            alternate: layout.objects(),
            index: self.path("index"),
        })
    }

    pub fn git(&self) -> MoveGit {
        MoveGit::new(&self.repo, &self.hooks())
    }
}
