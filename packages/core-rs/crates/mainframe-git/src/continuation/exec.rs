//! A git runner for continuation work: isolated environment, hooks and
//! maintenance off, no network transport, optional stdin and redirected
//! object storage, so a capture never writes into the repository it reads.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::io::AsyncWriteExt;
use tokio::process::{ChildStdout, Command};

use super::{ContinuationError, ContinuationResult};
use crate::git_exec::GitExecError;

const TIMEOUT: Duration = Duration::from_secs(120);

/// Variables that could point git at another repository, index or object store.
const INHERITED_GIT_VARS: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "GIT_CEILING_DIRECTORIES",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_EXTERNAL_DIFF",
    "GIT_SSH",
    "GIT_SSH_COMMAND",
    "GIT_ASKPASS",
    "GIT_PROXY_COMMAND",
    "LANGUAGE",
];

/// Where a capture writes new objects instead of the repository's own store.
#[derive(Debug, Clone)]
pub(super) struct ObjectRedirect {
    pub objects: PathBuf,
    pub alternate: PathBuf,
    pub index: PathBuf,
}

#[derive(Debug, Clone)]
pub(super) struct MoveGit {
    cwd: PathBuf,
    hooks: PathBuf,
    redirect: Option<ObjectRedirect>,
    identity: bool,
}

impl MoveGit {
    /// `hooks` must be a path with no hook files in it, such as a missing
    /// directory inside the operation's scratch space.
    pub fn new(cwd: &Path, hooks: &Path) -> Self {
        Self {
            cwd: cwd.to_path_buf(),
            hooks: hooks.to_path_buf(),
            redirect: None,
            identity: false,
        }
    }

    pub fn redirected(&self, redirect: ObjectRedirect) -> Self {
        Self {
            redirect: Some(redirect),
            ..self.clone()
        }
    }

    /// Fixed author, committer and date, so synthetic commits are reproducible.
    pub fn with_fixed_identity(&self) -> Self {
        Self {
            identity: true,
            ..self.clone()
        }
    }

    pub fn at(&self, cwd: &Path) -> Self {
        Self {
            cwd: cwd.to_path_buf(),
            ..self.clone()
        }
    }

    pub async fn text(&self, args: &[&str]) -> Result<String, GitExecError> {
        let out = self.run(args, None).await?;
        Ok(String::from_utf8_lossy(&out).into_owned())
    }

    pub async fn run(
        &self,
        args: &[&str],
        stdin: Option<Vec<u8>>,
    ) -> Result<Vec<u8>, GitExecError> {
        let mut cmd = self.command(args);
        cmd.stdin(if stdin.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        });
        let command = args.join(" ");
        let output = tokio::time::timeout(TIMEOUT, spawn_and_wait(cmd, stdin))
            .await
            .map_err(|_| GitExecError::TimedOut {
                command: command.clone(),
            })?
            .map_err(|error| GitExecError::Spawn(error.to_string()))?;
        if output.status.success() {
            return Ok(output.stdout);
        }
        Err(GitExecError::Failed {
            command,
            code: output.status.code(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        })
    }

    /// Runs git and hands its stdout to `read` while it is produced. A `read`
    /// that fails stops git.
    pub async fn piped<T>(
        &self,
        args: &[&str],
        stdin: Option<Vec<u8>>,
        read: impl AsyncFnOnce(ChildStdout) -> ContinuationResult<T>,
    ) -> ContinuationResult<T> {
        let command = args.join(" ");
        let running = async {
            let mut child = self.command(args).stdin(Stdio::piped()).spawn()?;
            if let Some(mut pipe) = child.stdin.take() {
                // Git reports what it didn't get to read by its exit status.
                tokio::spawn(async move { pipe.write_all(&stdin.unwrap_or_default()).await });
            }
            let Some(stdout) = child.stdout.take() else {
                return Err(std::io::Error::from(std::io::ErrorKind::BrokenPipe).into());
            };
            let value = read(stdout).await?;
            let output = child.wait_with_output().await?;
            if output.status.success() {
                return Ok(value);
            }
            Err(ContinuationError::Git(GitExecError::Failed {
                command: command.clone(),
                code: output.status.code(),
                stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            }))
        };
        tokio::time::timeout(TIMEOUT, running)
            .await
            .unwrap_or(Err(ContinuationError::Git(GitExecError::TimedOut {
                command: command.clone(),
            })))
    }

    fn command(&self, args: &[&str]) -> Command {
        let mut cmd = Command::new("git");
        for var in INHERITED_GIT_VARS {
            cmd.env_remove(var);
        }
        cmd.current_dir(&self.cwd)
            .env("LC_ALL", "C")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_OPTIONAL_LOCKS", "0")
            .args(self.config_args())
            .args(args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        if let Some(redirect) = &self.redirect {
            cmd.env("GIT_OBJECT_DIRECTORY", &redirect.objects)
                .env("GIT_ALTERNATE_OBJECT_DIRECTORIES", &redirect.alternate)
                .env("GIT_INDEX_FILE", &redirect.index);
        }
        if self.identity {
            for (key, value) in FIXED_IDENTITY {
                cmd.env(key, value);
            }
        }
        cmd
    }

    fn config_args(&self) -> Vec<OsString> {
        let mut hooks = OsString::from("core.hooksPath=");
        hooks.push(&self.hooks);
        let mut args = Vec::new();
        for setting in std::iter::once(hooks).chain(SAFE_CONFIG.iter().map(OsString::from)) {
            args.push(OsString::from("-c"));
            args.push(setting);
        }
        args
    }
}

const SAFE_CONFIG: &[&str] = &[
    "core.fsmonitor=false",
    "core.protectHFS=true",
    "core.protectNTFS=true",
    "gc.auto=0",
    "maintenance.auto=false",
    "fetch.writeCommitGraph=false",
    "fetch.fsckObjects=true",
    "protocol.allow=never",
    "protocol.file.allow=always",
    "commit.gpgSign=false",
    "i18n.commitEncoding=UTF-8",
    "submodule.recurse=false",
];

const FIXED_IDENTITY: &[(&str, &str)] = &[
    ("GIT_AUTHOR_NAME", "Mainframe"),
    ("GIT_AUTHOR_EMAIL", "continuation@mainframe.invalid"),
    ("GIT_AUTHOR_DATE", "@0 +0000"),
    ("GIT_COMMITTER_NAME", "Mainframe"),
    ("GIT_COMMITTER_EMAIL", "continuation@mainframe.invalid"),
    ("GIT_COMMITTER_DATE", "@0 +0000"),
];

async fn spawn_and_wait(
    mut cmd: Command,
    stdin: Option<Vec<u8>>,
) -> std::io::Result<std::process::Output> {
    let mut child = cmd.spawn()?;
    if let (Some(bytes), Some(mut pipe)) = (stdin, child.stdin.take()) {
        let writer = tokio::spawn(async move {
            let written = pipe.write_all(&bytes).await;
            drop(pipe);
            written
        });
        let output = child.wait_with_output().await?;
        let written = writer.await.map_err(std::io::Error::other)?;
        // A failed git closes stdin early; its own exit status explains why.
        if output.status.success() {
            written?;
        }
        return Ok(output);
    }
    child.wait_with_output().await
}

/// Whether a run exited 1, git's "nothing matched" answer for config and merge-base.
pub(super) fn is_exit_one(error: &GitExecError) -> bool {
    matches!(error, GitExecError::Failed { code: Some(1), .. })
}

/// Splits NUL-terminated git output into strings, dropping the empty tail.
pub(super) fn split_nul(bytes: &[u8]) -> Vec<String> {
    bytes
        .split(|b| *b == 0)
        .filter(|part| !part.is_empty())
        .map(|part| String::from_utf8_lossy(part).into_owned())
        .collect()
}
