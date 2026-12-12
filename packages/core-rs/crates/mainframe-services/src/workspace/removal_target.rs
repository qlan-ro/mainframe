//! Which worktree a forced removal would hit, and exactly what it would lose there.

use std::path::{Component, Path, PathBuf};

use mainframe_git::GitTimeout;

use sha2::{Digest, Sha256};
use tokio::io::AsyncReadExt;

use super::branch_delete::branch_tip;
use super::removal_hazards::STATUS_ARGS;
use super::worktree::run_worktree_git;

const LOCATE: [&str; 5] = [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
    "--show-toplevel",
    "--git-dir",
];

/// A linked worktree as its own git directory describes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkedWorktree {
    /// The path its registration names, which `git worktree list` shows.
    pub registered_at: String,
    /// The branch ref HEAD names, or `None` when HEAD is detached.
    pub head: Option<String>,
}

/// `real_path` as a linked worktree of the project: its top, with a git
/// directory of its own under the project's. `None` for anything else.
pub async fn linked_worktree(project_path: &str, real_path: &str) -> Option<LinkedWorktree> {
    let project = located(project_path, &LOCATE[..3]).await?;
    let target = located(real_path, &LOCATE).await?;
    let (Some(project_common), [Some(common), Some(top), Some(own)]) = (
        project.first(),
        [target.first(), target.get(1), target.get(2)],
    ) else {
        return None;
    };
    // A linked worktree's own git directory is not the shared one.
    if common != project_common || own == common || *top != canonical(real_path).await {
        return None;
    }
    let gitdir = tokio::fs::read_to_string(own.join("gitdir")).await.ok()?;
    let registered = lexical(&own.join(gitdir.trim()));
    let registered_at = registered.parent()?.to_string_lossy().into_owned();
    let symbolic = ["symbolic-ref", "-q", "HEAD"];
    let head = run_worktree_git(&symbolic, real_path, GitTimeout::Default)
        .await
        .ok()
        .map(|head| head.trim().to_string());
    Some(LinkedWorktree {
        registered_at,
        head,
    })
}

/// `path` with `.` and `..` folded away, without following links.
fn lexical(path: &Path) -> PathBuf {
    let mut folded = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                folded.pop();
            }
            other => folded.push(other),
        }
    }
    folded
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

/// A digest of every file state and commit a forced removal would destroy,
/// and the branch commit it read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemovalIdentity {
    pub digest: String,
    pub branch_tip: Option<String>,
}

/// Every staged object, file content and commit a forced removal would
/// destroy, so that any change between two readings changes the digest.
/// `None` when git or the disk could not be read, so no acknowledgement can match.
pub async fn removal_identity(
    project_path: &str,
    worktree_path: &str,
    branch_name: Option<&str>,
) -> Option<RemovalIdentity> {
    let mut identity = Sha256::new();
    // expected: an unreadable path reads as present, so git decides
    if tokio::fs::try_exists(worktree_path).await.unwrap_or(true) {
        file_states(worktree_path, &mut identity).await?;
        let verify = ["rev-parse", "--verify", "--quiet", "HEAD"];
        let head = run_worktree_git(&verify, worktree_path, GitTimeout::Default).await;
        feed(&mut identity, "head", head.as_deref().unwrap_or("unborn"));
        let own = ["HEAD", "--glob=refs/worktree/*", "--glob=refs/bisect/*"];
        commits(&own, None, worktree_path, &mut identity).await?;
    }
    let branch_tip = match branch_name {
        Some(branch) => branch_tip(project_path, branch).await,
        None => None,
    };
    if let (Some(branch), Some(tip)) = (branch_name, &branch_tip) {
        feed(&mut identity, "branch", tip);
        commits(&[tip], Some(branch), project_path, &mut identity).await?;
    }
    let digest = identity
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    Some(RemovalIdentity { digest, branch_tip })
}

fn feed(identity: &mut Sha256, label: &str, value: &str) {
    identity.update(label.as_bytes());
    identity.update([0]);
    identity.update(value.as_bytes());
    identity.update([0]);
}

/// Status entries, the index with each entry's object ID and flags, and the
/// content of every changed, untracked or hidden file.
async fn file_states(worktree_path: &str, identity: &mut Sha256) -> Option<()> {
    let status = run_worktree_git(&STATUS_ARGS, worktree_path, GitTimeout::Default)
        .await
        .ok()?;
    let index = ["ls-files", "-v", "--stage", "-z"];
    let index = run_worktree_git(&index, worktree_path, GitTimeout::Default)
        .await
        .ok()?;
    feed(identity, "status", &status);
    feed(identity, "index", &index);
    let root = Path::new(worktree_path);
    let mut entries = status.split('\0').filter(|entry| !entry.is_empty());
    while let Some(entry) = entries.next() {
        let (code, file) = entry.split_at_checked(3)?;
        if code.contains(['R', 'C']) {
            entries.next(); // the rename's source path, which status names but no longer holds
        }
        if code != "!! " {
            feed(identity, file, &fingerprint(&root.join(file)).await?);
        }
    }
    for entry in index.split('\0') {
        // Lowercase or `S` tags mark entries whose edits git status hides.
        if let Some((stage, file)) = entry.split_once('\t')
            && stage.starts_with(|t: char| t.is_ascii_lowercase() || t == 'S')
        {
            feed(identity, file, &fingerprint(&root.join(file)).await?);
        }
    }
    Some(())
}

/// The bytes at `path`: a file's SHA-256, a link's target, or that it is gone.
async fn fingerprint(path: &Path) -> Option<String> {
    let Ok(meta) = tokio::fs::symlink_metadata(path).await else {
        return Some("gone".to_string());
    };
    if meta.is_symlink() {
        let target = tokio::fs::read_link(path).await.ok()?;
        return Some(format!("link {}", target.to_string_lossy()));
    }
    if !meta.is_file() {
        return Some("directory".to_string());
    }
    let mut file = tokio::fs::File::open(path).await.ok()?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 64 * 1024];
    loop {
        match file.read(&mut buffer).await.ok()? {
            0 => break,
            read => hasher.update(&buffer[..read]),
        }
    }
    let digest: String = hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    Some(format!("file {digest}"))
}

/// The commits `revs` reach that no tag, remote or branch other than `branch` holds.
async fn commits(
    revs: &[&str],
    branch: Option<&str>,
    cwd: &str,
    identity: &mut Sha256,
) -> Option<()> {
    let mut args = vec!["rev-list"];
    args.extend_from_slice(revs);
    args.extend(["--not", "--tags", "--remotes"]);
    let excluded = branch.map(|branch| format!("--exclude={branch}"));
    args.extend(excluded.as_deref());
    args.push("--branches");
    let listed = run_worktree_git(&args, cwd, GitTimeout::Default)
        .await
        .ok()?;
    feed(identity, &format!("commits {}", revs.join(" ")), &listed);
    Some(())
}

#[cfg(test)]
#[path = "removal_target_tests.rs"]
mod tests;
