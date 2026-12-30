//! Commits and the trees they make, read from git for comparing two branches.

use std::collections::BTreeSet;

use mainframe_git::GitTimeout;

use super::worktree::run_worktree_git;

const MAX_CANDIDATES: usize = 200;
const MAX_PATHS: usize = 200;

pub(super) struct Commit {
    pub sha: String,
    pub committed: i64,
    pub parents: Vec<String>,
}

/// A commit of the default branch with one parent, and the files it changed.
pub(super) struct Change {
    pub commit: Commit,
    pub files: BTreeSet<String>,
}

impl Change {
    pub fn onto(&self) -> &str {
        self.commit.parents.first().map_or("", String::as_str)
    }

    /// Whether the commit left exactly `tree`.
    pub async fn is(&self, cwd: &str, made: Option<String>) -> bool {
        made.is_some() && made == tree(cwd, &self.commit.sha).await
    }
}

/// The tree a merge without conflicts makes. `None` also for a git older than `merge-tree --write-tree`.
pub(super) async fn merged_tree(
    cwd: &str,
    base: Option<&str>,
    ours: &str,
    theirs: &str,
) -> Option<String> {
    let base = base.map(|base| format!("--merge-base={base}"));
    let mut args = vec!["merge-tree", "--write-tree"];
    args.extend(base.as_deref());
    args.extend([ours, theirs]);
    run_worktree_git(&args, cwd, GitTimeout::Default)
        .await
        .ok()
        .and_then(|out| out.lines().next().map(str::to_string))
}

pub(super) async fn tree(cwd: &str, rev: &str) -> Option<String> {
    let rev = format!("{rev}^{{tree}}");
    let out = run_worktree_git(&["rev-parse", &rev], cwd, GitTimeout::Default).await;
    out.ok().map(|tree| tree.trim().to_string())
}

pub(super) async fn merge_base(cwd: &str, a: &str, b: &str) -> Option<String> {
    let out = run_worktree_git(&["merge-base", a, b], cwd, GitTimeout::Default).await;
    out.ok().map(|sha| sha.trim().to_string())
}

/// As git prints them, so names of two listings compare.
pub(super) async fn changed_files(cwd: &str, from: &str, to: &str) -> Option<BTreeSet<String>> {
    let args = ["diff-tree", "-r", "--name-only", "--no-renames", from, to];
    let out = run_worktree_git(&args, cwd, GitTimeout::Default)
        .await
        .ok()?;
    Some(out.lines().map(str::to_string).collect())
}

/// The commits of `range` with one parent that touch one of `paths`.
pub(super) async fn list_changes(
    cwd: &str,
    range: &str,
    paths: &BTreeSet<String>,
) -> Option<Vec<Change>> {
    let limit = format!("--max-count={MAX_CANDIDATES}");
    let format = format!("--format=\u{1}{COMMIT_FORMAT}");
    let mut args = vec!["log", "--no-show-signature", "--no-merges", "--full-diff"];
    args.extend(["--name-only", "--no-renames", &limit, &format, range, "--"]);
    let specs: Vec<String> = paths
        .iter()
        // A quoted name is no pathspec, and too many would not fit on a command line.
        .filter(|path| !path.starts_with('"') && paths.len() <= MAX_PATHS)
        .map(|path| format!(":(top,literal){path}"))
        .collect();
    args.extend(specs.iter().map(String::as_str));
    let out = run_worktree_git(&args, cwd, GitTimeout::Default)
        .await
        .ok()?;
    let mut changes = Vec::new();
    for entry in out.split('\u{1}').filter(|entry| !entry.trim().is_empty()) {
        let mut lines = entry.lines();
        let commit = parse_commit(lines.next()?)?;
        let files = lines.filter(|line| !line.is_empty()).map(str::to_string);
        if commit.parents.len() == 1 {
            changes.push(Change {
                commit,
                files: files.collect(),
            });
        }
    }
    Some(changes)
}

const COMMIT_FORMAT: &str = "%H %ct %P";

fn parse_commit(line: &str) -> Option<Commit> {
    let mut parts = line.split(' ');
    Some(Commit {
        sha: parts.next()?.to_string(),
        committed: parts.next()?.parse().ok()?,
        parents: parts
            .filter(|p| !p.is_empty())
            .map(str::to_string)
            .collect(),
    })
}

pub(super) async fn list_commits(cwd: &str, revs: &[&str]) -> Option<Vec<Commit>> {
    let format = format!("--format={COMMIT_FORMAT}");
    let mut args = vec!["log", "--no-show-signature", "--topo-order", &format];
    args.extend_from_slice(revs);
    args.push("--");
    let out = run_worktree_git(&args, cwd, GitTimeout::Default)
        .await
        .ok()?;
    out.lines().map(parse_commit).collect()
}
