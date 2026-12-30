use std::collections::HashSet;
use std::io::{Error, ErrorKind};
use std::path::{Component, Path, PathBuf};

use mainframe_git::{GitExecError, GitTimeout, exec_git};

use super::only_ignored;

/// A file that was asked for and not copied. The reason is a sentence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CopyFailure {
    pub file: String,
    pub reason: String,
}

/// Copies `files`, which Git ignores in `project`, to `project`'s `folder` in
/// `worktree`. A file that is there already stays as it is.
pub async fn copy_ignored(
    project: &str,
    worktree: &str,
    folder: &Path,
    files: &[String],
) -> Vec<CopyFailure> {
    let (inside, outside): (Vec<_>, Vec<_>) = files.iter().cloned().partition(|f| is_inside(f));
    let mut failures: Vec<_> = outside
        .into_iter()
        .map(|file| failure(file, "It is not in this project."))
        .collect();
    let ignored = only_ignored(project, inside.clone())
        .await
        .unwrap_or_default();
    let safe = ignored_there(worktree, folder, &inside).await;
    for file in inside {
        let copied = if !ignored.contains(&file) {
            // Asking for one that is gone names it as such.
            match tokio::fs::symlink_metadata(Path::new(project).join(&file)).await {
                Ok(_) => Err("Git doesn’t ignore it.".to_owned()),
                Err(error) => Err(reason(&error)),
            }
        } else if !safe.contains(&file) {
            Err("Git doesn’t ignore it on this branch.".to_owned())
        } else {
            copy(Path::new(project), Path::new(worktree), folder, &file)
                .await
                .map_err(|error| reason(&error))
        };
        if let Err(why) = copied {
            tracing::warn!(file, reason = why, "an ignored file was not copied");
            failures.push(failure(file, &why));
        }
    }
    failures
}

fn failure(file: String, reason: &str) -> CopyFailure {
    CopyFailure {
        file,
        reason: reason.to_owned(),
    }
}

fn is_inside(file: &str) -> bool {
    let mut parts = Path::new(file).components().peekable();
    parts
        .peek()
        .is_some_and(|first| first.as_os_str() != ".git")
        && parts.all(|part| matches!(part, Component::Normal(_)))
}

/// Which of them the worktree's own branch ignores: a copy that it does not
/// would show up as a new file, ready to be committed.
async fn ignored_there(worktree: &str, folder: &Path, files: &[String]) -> HashSet<String> {
    let mut ignored = HashSet::new();
    for file in files {
        let there = folder.join(file);
        let args = ["check-ignore", "-q", "--", &there.to_string_lossy()];
        match exec_git(&args, worktree, GitTimeout::Default).await {
            Ok(_) => {
                ignored.insert(file.clone());
            }
            Err(GitExecError::Failed { code: Some(1), .. }) => {}
            Err(error) => tracing::warn!(file, %error, "could not ask Git about an ignored file"),
        }
    }
    ignored
}

async fn copy(project: &Path, worktree: &Path, folder: &Path, file: &str) -> std::io::Result<()> {
    let from = tokio::fs::canonicalize(project.join(file)).await?;
    if !from.starts_with(tokio::fs::canonicalize(project).await?) {
        return Err(Error::other("It is a link that leads out of the project."));
    }
    let to = place(worktree, &folder.join(file)).await?;
    if tokio::fs::symlink_metadata(&to).await.is_ok() {
        return Ok(());
    }
    tokio::fs::copy(from, to).await.map(|_| ())
}

/// Where the copy goes, with its folders made. The branch can hold a link
/// where the file's folder is, which would lead the copy somewhere else.
async fn place(worktree: &Path, file: &Path) -> std::io::Result<PathBuf> {
    let mut at = worktree.to_path_buf();
    let folders = file.parent().unwrap_or(Path::new(""));
    for folder in folders.components() {
        at.push(folder);
        match tokio::fs::symlink_metadata(&at).await {
            Ok(found) if found.is_dir() => {}
            Ok(_) => return Err(Error::other("Its folder is not one in the worktree.")),
            Err(error) if error.kind() == ErrorKind::NotFound => {
                tokio::fs::create_dir(&at).await?;
            }
            Err(error) => return Err(error),
        }
    }
    Ok(worktree.join(file))
}

fn reason(error: &Error) -> String {
    match error.kind() {
        ErrorKind::NotFound => "It is no longer in your folder.".to_owned(),
        ErrorKind::PermissionDenied => "No permission to read it.".to_owned(),
        _ => error.to_string(),
    }
}
