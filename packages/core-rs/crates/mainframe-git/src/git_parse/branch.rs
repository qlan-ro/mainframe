//! `git branch` and `git for-each-ref refs/heads` parsers.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BranchList {
    pub current: String,
    pub all: Vec<String>,
    /// HEAD is detached and no longer at the ref git names, so `current` is
    /// empty and only git can say which commit it is on.
    pub head_moved: bool,
}

/// Parses `git branch --no-color [-a]` output into the current branch and the
/// full list of branch names. Remote branches keep their `remotes/<remote>/...`
/// prefix; the `remotes/origin/HEAD -> origin/main` pointer keeps its name so
/// callers can filter it. A detached HEAD resolves to the ref it points at, or
/// to `head_moved` once it has left that ref, and a rebase in progress to the
/// branch being rebased.
pub fn parse_branch_list(output: &str) -> BranchList {
    let mut all: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut head_moved = false;
    for line in output.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let rest = strip_branch_marker(line);
        let is_current = line.starts_with("* ");
        // Branch names cannot contain whitespace, so a parenthesized line
        // with a space is git's description of a HEAD that is on no branch.
        if rest.starts_with('(') && rest.contains(' ') {
            match describe_head(rest).filter(|_| is_current) {
                Some(HeadDescription::At(name)) => {
                    current = name.to_string();
                    all.push(current.clone());
                }
                Some(HeadDescription::Rebasing(branch)) => current = branch.to_string(),
                Some(HeadDescription::Moved) => head_moved = true,
                None => {}
            }
            continue;
        }
        let name = rest.split_whitespace().next().unwrap_or("");
        if name.is_empty() {
            continue;
        }
        if is_current {
            current = name.to_string();
        }
        all.push(name.to_string());
    }
    BranchList {
        current,
        all,
        head_moved,
    }
}

/// Strips the `* ` (current) or `+ ` (checked out in another worktree) marker
/// and the indentation after it. A marker without trailing whitespace is part
/// of the name, so the line is returned unchanged.
fn strip_branch_marker(line: &str) -> &str {
    let after_marker = line.strip_prefix(['*', '+']).unwrap_or(line);
    let name = after_marker.trim_start();
    if name.len() == after_marker.len() {
        line
    } else {
        name
    }
}

/// What `git branch` prints in place of a branch name when HEAD is on none.
enum HeadDescription<'a> {
    /// HEAD is still at this ref or commit, which has no line of its own.
    At(&'a str),
    /// This local branch is being rebased. It has its own line in the listing.
    Rebasing(&'a str),
    /// HEAD has moved away from the ref git names.
    Moved,
}

/// Reads `(HEAD detached at <ref>)`, `(HEAD detached from <ref>)`,
/// `(detached from <ref>)`, `(no branch, rebasing <branch>)` and
/// `(no branch, rebasing detached HEAD <sha>)`. Any other description, such
/// as `(no branch, bisect started on <branch>)`, names no current ref.
fn describe_head(rest: &str) -> Option<HeadDescription<'_>> {
    let inner = rest.trim_end().strip_prefix('(')?.strip_suffix(')')?;
    let is_ref = |name: &&str| !name.is_empty() && !name.contains(' ');
    if let Some(rebasing) = inner.strip_prefix("no branch, rebasing ") {
        return match rebasing.strip_prefix("detached HEAD ") {
            Some(sha) => Some(sha).filter(is_ref).map(HeadDescription::At),
            None => Some(rebasing).filter(is_ref).map(HeadDescription::Rebasing),
        };
    }
    let inner = inner.strip_prefix("HEAD ").unwrap_or(inner);
    if inner.starts_with("detached from ") {
        return Some(HeadDescription::Moved);
    }
    inner
        .strip_prefix("detached at ")
        .filter(is_ref)
        .map(HeadDescription::At)
}

/// The `git for-each-ref` format [`parse_branch_tracking`] reads: one line per
/// local branch, NUL-separated fields.
pub(crate) const TRACKING_FORMAT: &str = "--format=%(refname:lstrip=2)%00%(upstream:short)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:track,nobracket)";

/// A local branch's upstream and how far the two have diverged.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BranchTracking {
    pub branch: String,
    /// The upstream's short name, e.g. `origin/main`.
    pub upstream: String,
    /// The upstream's remote, or `.` when it tracks another local branch.
    pub remote: String,
    /// The branch name on the remote, without `refs/heads/`.
    pub remote_branch: String,
    pub ahead: i64,
    pub behind: i64,
}

impl BranchTracking {
    /// Whether the upstream is another local branch rather than a remote's.
    pub fn tracks_local_branch(&self) -> bool {
        self.remote == "."
    }
}

/// Parses `git for-each-ref refs/heads` output in [`TRACKING_FORMAT`] into one
/// entry per branch with a live upstream. Branches without an upstream, or
/// whose upstream ref no longer exists (`gone`), are omitted.
pub(crate) fn parse_branch_tracking(output: &str) -> Vec<BranchTracking> {
    output
        .lines()
        .filter_map(|line| {
            let mut fields = line.split('\0');
            let branch = fields.next()?;
            let upstream = fields.next()?;
            let remote = fields.next()?;
            let remote_ref = fields.next()?;
            let track = fields.next()?;
            if branch.is_empty() || upstream.is_empty() || track == "gone" {
                return None;
            }
            let (ahead, behind) = parse_track(track);
            Some(BranchTracking {
                branch: branch.to_string(),
                upstream: upstream.to_string(),
                remote: remote.to_string(),
                remote_branch: remote_ref
                    .strip_prefix("refs/heads/")
                    .unwrap_or(remote_ref)
                    .to_string(),
                ahead,
                behind,
            })
        })
        .collect()
}

/// The `git for-each-ref` format [`parse_commit_times`] reads.
pub(crate) const COMMIT_TIME_FORMAT: &str = "--format=%(refname:lstrip=2)%00%(committerdate:unix)";

/// Parses `git for-each-ref refs/heads` output in [`COMMIT_TIME_FORMAT`] into
/// each branch's last commit time, in Unix seconds.
pub(crate) fn parse_commit_times(output: &str) -> HashMap<String, i64> {
    output
        .lines()
        .filter_map(|line| {
            let (branch, time) = line.split_once('\0')?;
            Some((branch.to_string(), time.parse().ok()?))
        })
        .collect()
}

/// Reads `ahead N, behind M` (either clause optional, empty when in sync).
fn parse_track(track: &str) -> (i64, i64) {
    let mut ahead = 0;
    let mut behind = 0;
    for clause in track.split(", ") {
        if let Some(n) = clause.strip_prefix("ahead ") {
            ahead = n.parse().unwrap_or(0);
        } else if let Some(n) = clause.strip_prefix("behind ") {
            behind = n.parse().unwrap_or(0);
        }
    }
    (ahead, behind)
}

#[cfg(test)]
#[path = "branch_tests.rs"]
mod tests;
