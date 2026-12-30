//! The repository's default branch, and which of a branch's commits it does not hold.

use std::collections::BTreeSet;
use std::time::Duration;

use mainframe_git::GitTimeout;

use super::commit_log::{
    Change, Commit, changed_files, list_changes, list_commits, merge_base, merged_tree, tree,
};
use super::worktree::{get_worktrees, run_worktree_git, short_branch};

/// Beyond these a branch is not replayed, and its commits count as missing.
const MAX_BRANCH_COMMITS: usize = 100;
const FETCH_LIMIT: Duration = Duration::from_secs(5);

/// A commit a removal has to keep, as the person knows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LooseCommit {
    pub sha: String,
    pub subject: String,
}

/// The default branch by name, with every copy of it the repository has.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DefaultBranch {
    pub name: String,
    refs: Vec<String>,
}

/// `None` when the repository has no branch that can be told as its default.
pub async fn default_branch(project_path: &str) -> Option<DefaultBranch> {
    let head = ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"];
    let configured = ["config", "--get", "init.defaultBranch"];
    let mut names = Vec::new();
    // expected: git exits 1 for a pointer or a setting that is absent
    if let Ok(target) = run_worktree_git(&head, project_path, GitTimeout::Default).await {
        names.extend(
            target
                .trim()
                .strip_prefix("refs/remotes/origin/")
                .map(str::to_string),
        );
    }
    names.extend(["main".to_string(), "master".to_string()]);
    if let Ok(name) = run_worktree_git(&configured, project_path, GitTimeout::Default).await {
        names.push(name.trim().to_string());
    }
    // A repository that names it otherwise: what the main checkout is on.
    let main_checkout = get_worktrees(project_path).await.into_iter().next();
    names.extend(main_checkout.and_then(|main| Some(short_branch(&main.branch?).to_string())));
    for name in names {
        let mut refs = Vec::new();
        for copy in [
            format!("refs/remotes/origin/{name}"),
            format!("refs/heads/{name}"),
        ] {
            if ref_tip(project_path, &copy).await.is_some() {
                refs.push(copy);
            }
        }
        if !refs.is_empty() {
            return Some(DefaultBranch { name, refs });
        }
    }
    None
}

/// Brings origin's copy of the default branch up to date, so a merge made on the server is seen.
/// Whether that copy moved.
pub async fn refresh_default_branch(project_path: &str, base: &DefaultBranch) -> bool {
    let origin = format!("refs/remotes/origin/{}", base.name);
    if !base.refs.contains(&origin) {
        return false;
    }
    let before = ref_tip(project_path, &origin).await;
    let fetch = ["fetch", "--quiet", "--no-tags", "origin", &base.name];
    if let Err(error) = run_worktree_git(&fetch, project_path, GitTimeout::After(FETCH_LIMIT)).await
    {
        tracing::debug!(%error, path = %project_path, "could not refresh the default branch");
    }
    ref_tip(project_path, &origin).await != before
}

async fn ref_tip(project_path: &str, name: &str) -> Option<String> {
    let verify = ["rev-parse", "--verify", "--quiet", name];
    let tip = run_worktree_git(&verify, project_path, GitTimeout::Default).await;
    tip.ok()
}

/// Where the commits of a branch at `tip` are besides the branch itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BranchWork {
    /// The default branch's name, when there is one to compare with.
    pub base: Option<String>,
    /// The commits whose work the default branch does not hold, newest first.
    /// With no default branch, every commit no other local branch or tag has.
    pub missing: Vec<LooseCommit>,
    /// Those of `missing` that no other branch or tag has, on a remote or here.
    pub nowhere: Vec<LooseCommit>,
    /// Another local branch or a tag has every commit.
    pub kept_elsewhere: bool,
}

impl BranchWork {
    /// Whether the branch can go by itself. A remote's copy is not enough: it
    /// is gone with the next prune once the server deletes the branch.
    pub fn is_saved(&self) -> bool {
        self.missing.is_empty() || self.kept_elsewhere
    }
}

/// Reads [`BranchWork`]. `None` when git can't tell. The default branch holds a
/// commit when it is there itself, when a commit there makes the same change,
/// or when it was squashed into one.
pub async fn branch_work(project_path: &str, branch: &str, tip: &str) -> Option<BranchWork> {
    let exclude = format!("--exclude={branch}");
    let local = ["--tags", &exclude, "--branches"];
    let anywhere = ["--tags", "--remotes", &exclude, "--branches"];
    let not_local = commits_beyond(project_path, tip, &local).await?;
    let not_anywhere = commits_beyond(project_path, tip, &anywhere).await?;
    let base = default_branch(project_path).await.and_then(|mut base| {
        // A branch does not save its own commits.
        base.refs
            .retain(|copy| *copy != format!("refs/heads/{branch}"));
        (!base.refs.is_empty()).then_some(base)
    });
    let missing = match &base {
        Some(base) => {
            let refs: Vec<&str> = base.refs.iter().map(String::as_str).collect();
            let mut missing = commits_beyond(project_path, tip, &refs).await?;
            for held in refs {
                if missing.is_empty() || missing.len() > MAX_BRANCH_COMMITS {
                    break;
                }
                missing = not_replayed(project_path, held, missing).await?;
            }
            missing
        }
        None => commits_beyond(project_path, tip, &local).await?,
    };
    let nowhere: BTreeSet<&str> = not_anywhere.iter().map(|c| c.sha.as_str()).collect();
    let missing = named(project_path, &missing).await?;
    Some(BranchWork {
        base: base.map(|base| base.name),
        nowhere: missing
            .iter()
            .filter(|commit| nowhere.contains(commit.sha.as_str()))
            .cloned()
            .collect(),
        missing,
        kept_elsewhere: not_local.is_empty(),
    })
}

async fn commits_beyond(cwd: &str, tip: &str, held: &[&str]) -> Option<Vec<Commit>> {
    let mut revs = vec![tip, "--not"];
    revs.extend_from_slice(held);
    list_commits(cwd, &revs).await
}

/// Drops every commit that `held` has under another id.
async fn not_replayed(cwd: &str, held: &str, own: Vec<Commit>) -> Option<Vec<Commit>> {
    let tip = own.first()?.sha.clone();
    let Some(fork) = merge_base(cwd, held, &tip).await else {
        return Some(own);
    };
    let paths = changed_files(cwd, &fork, &tip).await?;
    let changes = list_changes(cwd, &format!("{fork}..{held}"), &paths).await?;
    let mut saved = BTreeSet::new();
    let mut kept = Vec::new();
    for commit in own {
        if saved.contains(&commit.sha) {
            continue;
        }
        if squashed(cwd, held, &commit, &changes).await? {
            let part = list_commits(cwd, &[&commit.sha, "--not", held]).await?;
            saved.extend(part.into_iter().map(|part| part.sha));
        } else if !same_change(cwd, &commit, &changes).await? {
            kept.push(commit);
        }
    }
    Some(kept)
}

/// Whether one commit of `changes` is what a server makes when it squashes the branch at `commit`.
async fn squashed(cwd: &str, held: &str, commit: &Commit, changes: &[Change]) -> Option<bool> {
    let start = merge_base(cwd, held, &commit.sha).await?;
    let files = changed_files(cwd, &start, &commit.sha).await?;
    for change in changes {
        // A commit made after the squash can't be part of it.
        if !files.is_empty()
            && change.files == files
            && commit.committed <= change.commit.committed
            && change
                .is(
                    cwd,
                    merged_tree(cwd, None, change.onto(), &commit.sha).await,
                )
                .await
        {
            return Some(true);
        }
    }
    Some(false)
}

/// Whether one commit of `changes` makes exactly this commit's change, or it is a merge git makes by itself.
async fn same_change(cwd: &str, commit: &Commit, changes: &[Change]) -> Option<bool> {
    let parent = match commit.parents.as_slice() {
        [parent] => parent,
        [ours, theirs] => {
            let clean = merged_tree(cwd, None, ours, theirs).await;
            return Some(clean.is_some() && clean == tree(cwd, &commit.sha).await);
        }
        _ => return Some(false),
    };
    let files = changed_files(cwd, parent, &commit.sha).await?;
    if files.is_empty() {
        return Some(false);
    }
    for change in changes {
        let onto = change.onto();
        if change.files == files
            && change
                .is(cwd, merged_tree(cwd, Some(parent), onto, &commit.sha).await)
                .await
        {
            return Some(true);
        }
    }
    Some(false)
}

async fn named(cwd: &str, commits: &[Commit]) -> Option<Vec<LooseCommit>> {
    if commits.is_empty() {
        return Some(Vec::new());
    }
    let mut args = vec![
        "log",
        "--no-show-signature",
        "--no-walk=unsorted",
        "--format=%H %s",
    ];
    args.extend(
        commits
            .iter()
            .take(MAX_BRANCH_COMMITS)
            .map(|c| c.sha.as_str()),
    );
    let out = run_worktree_git(&args, cwd, GitTimeout::Default)
        .await
        .ok()?;
    let names = out.lines().filter_map(|line| line.split_once(' '));
    let mut named: Vec<LooseCommit> = names
        .map(|(sha, subject)| LooseCommit {
            sha: sha.to_string(),
            subject: subject.to_string(),
        })
        .collect();
    // Every commit counts, also one past the names read.
    named.extend(commits.iter().skip(named.len()).map(|c| LooseCommit {
        sha: c.sha.clone(),
        subject: String::new(),
    }));
    Some(named)
}

#[cfg(test)]
#[path = "default_branch_tests.rs"]
mod tests;
