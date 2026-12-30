//! `GitService`: the git operations the daemon exposes, built on `exec_git`
//! and the `git_parse` parsers. Mutating operations hold the per-project lock.
//!
//! Every user-supplied ref or name follows `--end-of-options` or, for `checkout`,
//! is refused when it starts with `-`. A value such as `--upload-pack=<cmd>` never
//! reaches git as an option.

use std::future::Future;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::git_exec::{GitExecError, GitTimeout, exec_git_with_input};
use crate::git_parse::{
    BranchList, DiffEntry, RemoteUrl, parse_branch_list, parse_diff_name_status_z,
    parse_remote_urls,
};

/// Builds a `Vec<String>` git argv from string-like values.
macro_rules! argv {
    ($($x:expr),* $(,)?) => { vec![$($x.to_string()),*] };
}

mod branches;
mod commit;
mod commit_all;
mod commit_material;
mod moves;
mod operation;
mod operation_branches;
mod preview;
mod push;
mod revs;
mod submodule;
mod sync;
mod tree_state;
mod undo_commit;

pub use commit_material::CommitMaterial;
pub use tree_state::{ListedFile, WorkingTree};

#[cfg(test)]
mod test_support;

/// Separates git options from the user-supplied refs that follow.
const END_OF_OPTIONS: &str = "--end-of-options";

/// Makes git match every pathspec literally, so a file named `a*.txt` never
/// also selects `ab.txt`. A global option: it goes before the subcommand.
const LITERAL_PATHSPECS: &str = "--literal-pathspecs";

/// `detect_base_branch()`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedBaseBranch {
    pub base_branch: String,
    pub merge_base: String,
}

/// `abort()`'s result.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AbortResult {
    pub aborted: bool,
}

/// Errors from `GitService` methods. The `Display` text reaches API clients.
#[derive(Debug, thiserror::Error)]
pub enum GitServiceError {
    #[error(transparent)]
    Exec(#[from] GitExecError),
    #[error("Nothing to commit")]
    NothingToCommit,
    #[error(
        "Nothing to commit. Uncommitted changes inside a submodule must be committed there first: {}",
        .0.join(", ")
    )]
    OnlySubmoduleChanges(Vec<String>),
    #[error(
        "Some files still have conflicts: {}. Resolve them and mark each one with `git add`, then try again.",
        .0.join(", ")
    )]
    UnresolvedConflicts(Vec<String>),
    #[error(
        "The files changed after this list was loaded, so nothing was committed. Check the updated list, then try again."
    )]
    TreeChanged,
    #[error("A rebase is in progress. Continue it instead of committing.")]
    RebaseInProgress,
    #[error("Something newer was committed since, so this commit stays.")]
    CommitNotNewest,
    #[error("This commit is already pushed, so it stays.")]
    CommitPushed,
    #[error("This commit finished a merge, so it stays.")]
    CommitIsMerge,
    #[error("This is the first commit and it is on no branch, so it stays.")]
    CommitOnNoBranch,
    #[error("No rebase is in progress.")]
    NoRebaseInProgress,
    /// git exits 0 when a rebase pauses at an `edit` or `break` step.
    #[error(
        "The rebase stopped before it finished, and no file has a conflict. Continue it or abort it."
    )]
    RebaseStopped,
    #[error("Invalid remote branch name: {0}")]
    InvalidRemoteBranch(String),
    #[error("Not a branch or commit: {0}")]
    InvalidRef(String),
    /// A push named no branch while HEAD is detached (including during a
    /// rebase or bisect), so there is no branch to push.
    #[error("HEAD is not on a branch")]
    NotOnBranch,
    /// git succeeded but printed something the caller could not read.
    #[error("Unexpected git output: {0}")]
    UnexpectedOutput(String),
}

/// The single subprocess seam. Production uses [`RealGitExec`]; tests inject a
/// recording fake to assert the exact git argv. `input` is git's stdin.
pub trait GitExec: Send + Sync {
    fn exec(
        &self,
        args: &[String],
        cwd: &str,
        timeout: GitTimeout,
        input: Option<Vec<u8>>,
    ) -> impl Future<Output = Result<String, GitExecError>> + Send;
}

/// The production executor: shells out to git.
#[derive(Debug, Clone, Copy, Default)]
pub struct RealGitExec;

impl GitExec for RealGitExec {
    async fn exec(
        &self,
        args: &[String],
        cwd: &str,
        timeout: GitTimeout,
        input: Option<Vec<u8>>,
    ) -> Result<String, GitExecError> {
        exec_git_with_input(args, cwd, timeout, input).await
    }
}

pub struct GitService<E = RealGitExec> {
    project_path: String,
    exec: E,
}

impl GitService<RealGitExec> {
    pub fn for_project(project_path: impl Into<String>) -> Self {
        Self {
            project_path: project_path.into(),
            exec: RealGitExec,
        }
    }
}

impl<E: GitExec> GitService<E> {
    #[cfg(test)]
    fn with_exec(project_path: String, exec: E) -> Self {
        Self { project_path, exec }
    }

    async fn git(&self, args: Vec<String>) -> Result<String, GitExecError> {
        self.exec
            .exec(&args, &self.project_path, GitTimeout::Default, None)
            .await
    }

    async fn git_with_input(
        &self,
        args: Vec<String>,
        input: Vec<u8>,
    ) -> Result<String, GitExecError> {
        self.exec
            .exec(&args, &self.project_path, GitTimeout::Default, Some(input))
            .await
    }

    /// Runs a network operation, which may outlast the default timeout.
    async fn git_unbounded(&self, args: Vec<String>) -> Result<String, GitExecError> {
        self.exec
            .exec(&args, &self.project_path, GitTimeout::Unbounded, None)
            .await
    }

    /// The repository's git directory as an absolute path. Plain `--git-dir`
    /// prints `.git` relative to the project, which would resolve against the
    /// daemon's own working directory.
    async fn git_dir(&self) -> Result<PathBuf, GitExecError> {
        let out = self.git(argv!["rev-parse", "--absolute-git-dir"]).await?;
        Ok(PathBuf::from(out.trim()))
    }

    async fn branch_info(&self, all: bool) -> Result<BranchList, GitExecError> {
        let mut args = argv!["branch", "--no-color"];
        if all {
            args.push("-a".to_string());
        }
        let mut list = parse_branch_list(&self.git(args).await?);
        if list.head_moved {
            let head = self.git(argv!["rev-parse", "--short", "HEAD"]).await?;
            list.current = head.trim().to_string();
            list.all.insert(0, list.current.clone());
        }
        Ok(list)
    }

    pub async fn current_branch(&self) -> Result<String, GitServiceError> {
        Ok(self.branch_info(false).await?.current)
    }

    /// Raw `git status --porcelain -z` output, for the `git_parse` status parsers.
    /// `-uall` lists each file inside a new directory; without it git reports
    /// the bare `dir/`, which the status parsers drop as a directory entry.
    pub async fn status_raw(&self) -> Result<String, GitServiceError> {
        Ok(self
            .git(argv!["status", "--porcelain", "-z", "-uall"])
            .await?)
    }

    /// `git diff <args>`. The caller owns `args`, options included, so it must
    /// keep untrusted values out of option position.
    pub async fn diff(&self, args: &[String]) -> Result<String, GitServiceError> {
        let mut a = argv!["diff"];
        a.extend_from_slice(args);
        Ok(self.git(a).await?)
    }

    /// The files that differ between `rev` (a commit or `a..b` range) and,
    /// for a single commit, the working tree. `paths` narrows the comparison
    /// and is matched literally.
    pub async fn diff_name_status(
        &self,
        rev: &str,
        paths: &[String],
    ) -> Result<Vec<DiffEntry>, GitServiceError> {
        let mut args = argv![
            LITERAL_PATHSPECS,
            "diff",
            "--name-status",
            "-z",
            END_OF_OPTIONS,
            rev,
            "--"
        ];
        args.extend_from_slice(paths);
        Ok(parse_diff_name_status_z(&self.git(args).await?))
    }

    pub async fn show(&self, git_ref: &str) -> Result<String, GitServiceError> {
        Ok(self.git(argv!["show", END_OF_OPTIONS, git_ref]).await?)
    }

    /// Every remote's name and URL, deduped across the fetch/push pair `git
    /// remote -v` prints for each. No filtering — callers derive `owner/repo`
    /// (e.g. `github_repo_from_url`) themselves.
    pub async fn remotes_with_urls(&self) -> Result<Vec<RemoteUrl>, GitServiceError> {
        Ok(parse_remote_urls(&self.git(argv!["remote", "-v"]).await?))
    }
}
