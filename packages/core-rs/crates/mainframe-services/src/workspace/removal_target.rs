//! Which worktree a forced removal would hit, and exactly what it would lose there.

use std::path::{Path, PathBuf};

use mainframe_git::GitTimeout;

use super::removal_hazards::STATUS_ARGS;
use super::worktree::{branch_exists, run_worktree_git};

const LOCATE: [&str; 5] = [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
    "--show-toplevel",
    "--git-dir",
];

/// Whether `real_path` is the top of a linked worktree whose git directory is
/// the project's. A directory now holding another repository's worktree fails.
pub async fn is_worktree_of(project_path: &str, real_path: &str) -> bool {
    let (Some(project), Some(target)) = (
        located(project_path, &LOCATE[..3]).await,
        located(real_path, &LOCATE).await,
    ) else {
        return false;
    };
    let (Some(project_common), [Some(common), Some(top), Some(own)]) = (
        project.first(),
        [target.first(), target.get(1), target.get(2)],
    ) else {
        return false;
    };
    // A linked worktree's own git directory is not the shared one.
    common == project_common && own != common && *top == canonical(real_path).await
}

async fn located(cwd: &str, args: &[&str]) -> Option<Vec<PathBuf>> {
    let out = run_worktree_git(args, cwd, GitTimeout::Default)
        .await
        .ok()?;
    let mut paths = Vec::new();
    for line in out.lines() {
        paths.push(canonical(line.trim()).await);
    }
    Some(paths)
}

async fn canonical(path: &str) -> PathBuf {
    tokio::fs::canonicalize(path)
        .await
        .unwrap_or_else(|_| PathBuf::from(path))
}

/// Every file state and commit a forced removal would destroy, spelled out so
/// that any change between two readings changes the text. `None` when git
/// could not read it, so no acknowledgement can match.
pub async fn removal_identity(
    project_path: &str,
    worktree_path: &str,
    branch_name: Option<&str>,
) -> Option<String> {
    let mut identity = String::new();
    // expected: an unreadable path reads as present, so git decides
    if tokio::fs::try_exists(worktree_path).await.unwrap_or(true) {
        file_states(worktree_path, &mut identity).await?;
        let own = ["HEAD", "--glob=refs/worktree/*", "--glob=refs/bisect/*"];
        commits(&own, worktree_path, &mut identity).await?;
    }
    if let Some(branch) = branch_name
        && branch_exists(project_path, branch).await
    {
        let head = format!("refs/heads/{branch}");
        commits(&[&head], project_path, &mut identity).await?;
    }
    Some(identity)
}

/// Status entries, index flags, and the size and change time of each changed file.
async fn file_states(worktree_path: &str, identity: &mut String) -> Option<()> {
    let status = run_worktree_git(&STATUS_ARGS, worktree_path, GitTimeout::Default)
        .await
        .ok()?;
    let index = ["ls-files", "-v", "-z"];
    let index = run_worktree_git(&index, worktree_path, GitTimeout::Default)
        .await
        .ok()?;
    for entry in status.split('\0').filter(|entry| !entry.is_empty()) {
        identity.push_str(&format!("status {entry}"));
        if !entry.starts_with("!! ")
            && let Some(file) = entry.get(3..)
        {
            stamp(&Path::new(worktree_path).join(file), identity).await;
        }
        identity.push('\n');
    }
    for entry in index.split('\0') {
        // Lowercase or `S` tags mark entries whose edits git status hides.
        if let Some((tag, file)) = entry.split_once(' ')
            && tag.starts_with(|t: char| t.is_ascii_lowercase() || t == 'S')
        {
            identity.push_str(&format!("hidden {file}"));
            stamp(&Path::new(worktree_path).join(file), identity).await;
            identity.push('\n');
        }
    }
    Some(())
}

async fn stamp(path: &Path, identity: &mut String) {
    match tokio::fs::symlink_metadata(path).await {
        Ok(meta) => {
            let changed = meta
                .modified()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |since| since.as_nanos());
            identity.push_str(&format!(" {} {changed}", meta.len()));
        }
        Err(_) => identity.push_str(" gone"),
    }
}

/// The commits `revs` reach that no branch, tag or remote other than themselves holds.
async fn commits(revs: &[&str], cwd: &str, identity: &mut String) -> Option<()> {
    let mut args = vec!["rev-list"];
    args.extend_from_slice(revs);
    args.extend(["--not", "--tags", "--remotes"]);
    let excluded: Vec<String> = revs
        .iter()
        .filter_map(|rev| rev.strip_prefix("refs/heads/"))
        .map(|branch| format!("--exclude={branch}"))
        .collect();
    args.extend(excluded.iter().map(String::as_str));
    args.push("--branches");
    let listed = run_worktree_git(&args, cwd, GitTimeout::Default)
        .await
        .ok()?;
    identity.push_str(&format!("commits {} {}", revs.join(" "), listed.trim()));
    identity.push('\n');
    Some(())
}

#[cfg(test)]
#[path = "removal_target_tests.rs"]
mod tests;
