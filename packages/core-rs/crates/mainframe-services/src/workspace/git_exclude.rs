//! The repository's local ignore list, `.git/info/exclude`.

use std::path::Path;

use mainframe_git::GitTimeout;
use tokio::io::AsyncWriteExt;

use super::worktree::{WorktreeError, run_worktree_git};

/// Hides `<project>/<dir_name>/`, which holds linked worktrees, from git.
pub async fn hide_worktree_dir(project_path: &str, dir_name: &str) {
    // best-effort: commits leave linked worktrees out either way
    if let Err(error) = exclude_worktree_dir(project_path, dir_name).await {
        tracing::warn!(%error, path = %project_path, "failed to exclude the worktree directory from git");
    }
}

/// Adds `<project>/<dir_name>/` to `.git/info/exclude`, unless git already
/// ignores it or tracks files in it, whose new siblings must stay visible.
async fn exclude_worktree_dir(project_path: &str, dir_name: &str) -> Result<(), WorktreeError> {
    if matches!(dir_name, "." | "..") {
        return Ok(());
    }
    let git = |args: Vec<String>| async move {
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        run_worktree_git(&args, project_path, GitTimeout::Default).await
    };
    let dir = format!("{dir_name}/");
    let owned = |args: &[&str]| args.iter().map(ToString::to_string).collect::<Vec<_>>();
    // expected: git exits 1 for a path it does not ignore
    if git(owned(&["check-ignore", "-q", "--", &dir]))
        .await
        .is_ok()
    {
        return Ok(());
    }
    if !git(owned(&["ls-files", "-z", "--", &dir]))
        .await?
        .is_empty()
    {
        return Ok(());
    }
    let prefix = git(owned(&["rev-parse", "--show-prefix"])).await?;
    let file = git(owned(&["rev-parse", "--git-path", "info/exclude"])).await?;
    let pattern = format!("/{}{dir}", escape_pattern(prefix.trim_end_matches('\n')));
    let file = Path::new(project_path).join(file.trim_end_matches('\n'));
    append_line(&file, &pattern).await?;
    Ok(())
}

/// How `keep_out_of_git` left a file.
#[derive(Debug, PartialEq, Eq)]
pub enum Kept {
    Out,
    /// Git has the file already, and no ignore rule changes that.
    Tracked,
    NoRepository,
}

/// Has git ignore `<folder>/<name>`, by the local list when no rule does yet.
/// An error means that git would still take the file.
pub async fn keep_out_of_git(folder: &str, name: &str) -> Result<Kept, WorktreeError> {
    let git = |args: Vec<String>| async move {
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        run_worktree_git(&args, folder, GitTimeout::Default).await
    };
    let owned = |args: &[&str]| args.iter().map(ToString::to_string).collect::<Vec<_>>();
    if !in_repository(folder) {
        return Ok(Kept::NoRepository);
    }
    if !git(owned(&["ls-files", "-z", "--", name]))
        .await?
        .is_empty()
    {
        return Ok(Kept::Tracked);
    }
    let ignored = owned(&["check-ignore", "-q", "--", name]);
    // expected: git exits 1 for a path it does not ignore
    if git(ignored.clone()).await.is_ok() {
        return Ok(Kept::Out);
    }
    let prefix = git(owned(&["rev-parse", "--show-prefix"])).await?;
    let file = git(owned(&["rev-parse", "--git-path", "info/exclude"])).await?;
    let pattern = format!("/{}{name}", escape_pattern(prefix.trim_end_matches('\n')));
    let file = Path::new(folder).join(file.trim_end_matches('\n'));
    append_line(&file, &pattern).await?;
    // A rule like `!.env*` in the project wins over the local list.
    git(ignored).await?;
    Ok(Kept::Out)
}

/// By the folder itself: a git that fails must not read as "no repository".
#[must_use]
pub fn in_repository(folder: &str) -> bool {
    Path::new(folder)
        .ancestors()
        .any(|dir| dir.join(".git").symlink_metadata().is_ok())
}

fn escape_pattern(path: &str) -> String {
    let mut escaped = String::with_capacity(path.len());
    for c in path.chars() {
        if matches!(c, '\\' | '*' | '?' | '[') {
            escaped.push('\\');
        }
        escaped.push(c);
    }
    escaped
}

async fn append_line(path: &Path, line: &str) -> std::io::Result<()> {
    let existing = match tokio::fs::read(path).await {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(err) => return Err(err),
    };
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let separator = match existing.last() {
        None | Some(b'\n') => "",
        Some(_) => "\n",
    };
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .await?;
    file.write_all(format!("{separator}{line}\n").as_bytes())
        .await?;
    file.flush().await
}

#[cfg(test)]
#[path = "git_exclude_tests.rs"]
mod tests;
