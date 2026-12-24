//! Puts an imported worktree on a branch: the source's name when it is free
//! here, else that name with a short number.

use std::path::Path;

use super::exec::MoveGit;
use super::import::{open, owned_admin_dir};
use super::repo::Scratch;
use super::{ContinuationError, ContinuationResult, ContinuationTarget};
use crate::project_lock::acquire_project_lock;

/// In the worktree's admin directory: the branch this import is about to
/// create, so a retry after a crash reuses it, and on the next line the name
/// the source asked for.
const CHOSEN: &str = "mainframe-continuation-branch";
const MAX_SUFFIX: usize = 999;

/// Whether Git accepts `name` as a branch name.
pub async fn is_branch_name(name: &str) -> ContinuationResult<bool> {
    if name.starts_with('-') || name == "HEAD" {
        return Ok(false);
    }
    let scratch = Scratch::new()?;
    let git = MoveGit::new(&std::env::temp_dir(), &scratch.hooks());
    let full = format!("refs/heads/{name}");
    match git.run(&["check-ref-format", &full], None).await {
        Ok(_) => Ok(true),
        Err(crate::git_exec::GitExecError::Failed { .. }) => Ok(false),
        Err(error) => Err(error.into()),
    }
}

/// Git stores `a` and `a/b` as a file and a folder, and some file systems
/// ignore case, so those names clash as well as equal ones.
fn is_free(name: &str, taken: &[String]) -> bool {
    let name = name.to_lowercase();
    let inside = |outer: &str, inner: &str| {
        inner
            .strip_prefix(outer)
            .is_some_and(|rest| rest.starts_with('/'))
    };
    taken.iter().all(|other| {
        let other = other.to_lowercase();
        other != name && !inside(&other, &name) && !inside(&name, &other)
    })
}

fn choose(wanted: &str, taken: &[String]) -> Option<String> {
    let flat = wanted.replace('/', "-");
    [wanted, &flat].into_iter().find_map(|base| {
        std::iter::once(base.to_owned())
            .chain((2..=MAX_SUFFIX).map(|n| format!("{base}-{n}")))
            .find(|name| is_free(name, taken))
    })
}

async fn branches(git: &MoveGit) -> ContinuationResult<Vec<String>> {
    let out = git
        .text(&["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"])
        .await?;
    Ok(out.lines().map(str::to_owned).collect())
}

/// Puts the imported worktree of `target` on `wanted` or a free variant of it
/// at its current commit, and returns the name. Files and index stay as they
/// are. A worktree already on a branch keeps it.
pub async fn check_out_branch(
    target: &ContinuationTarget,
    wanted: &str,
) -> ContinuationResult<String> {
    if !is_branch_name(wanted).await? {
        return Err(ContinuationError::InvalidTarget("branch name"));
    }
    let dest = open(target).await?;
    let _guard = acquire_project_lock(&dest.layout.common_dir.to_string_lossy()).await;
    let admin = owned_admin_dir(&dest)
        .await?
        .ok_or(ContinuationError::InvalidTarget("worktree"))?;
    let wt = dest.git.at(&dest.place.path);
    if let Some(current) = super::review::branch(&wt).await {
        return Ok(current);
    }
    let head = super::repo::head_commit(&wt).await?;
    let taken = branches(&wt).await?;
    let name = match started(&wt, &admin, &head, &taken).await? {
        Some(name) => name,
        None => create(&wt, &admin, &head, wanted, &taken).await?,
    };
    let full = format!("refs/heads/{name}");
    wt.run(
        &["symbolic-ref", "-m", "mainframe: moved chat", "HEAD", &full],
        None,
    )
    .await?;
    Ok(name)
}

/// The checked-out branch under the name it had before moves numbered it, so
/// a second move doesn't number the number.
pub(super) async fn original(git: &MoveGit, admin: &Path) -> Option<String> {
    let current = super::review::branch(git).await?;
    let record = tokio::fs::read_to_string(admin.join(CHOSEN)).await;
    let asked = record.ok().and_then(|record| {
        let (chosen, asked) = record.split_once('\n')?;
        (chosen == current).then(|| asked.to_owned())
    });
    Some(asked.unwrap_or(current))
}

/// The branch an interrupted call created and did not check out.
async fn started(
    git: &MoveGit,
    admin: &Path,
    head: &str,
    taken: &[String],
) -> ContinuationResult<Option<String>> {
    let Ok(record) = tokio::fs::read_to_string(admin.join(CHOSEN)).await else {
        return Ok(None);
    };
    let name = record.lines().next().unwrap_or_default().to_owned();
    if !taken.contains(&name) {
        return Ok(None);
    }
    let full = format!("refs/heads/{name}");
    let at = git.text(&["rev-parse", "--verify", &full]).await?;
    Ok((at.trim() == head).then_some(name))
}

async fn create(
    git: &MoveGit,
    admin: &Path,
    head: &str,
    wanted: &str,
    taken: &[String],
) -> ContinuationResult<String> {
    let name =
        choose(wanted, taken).ok_or(ContinuationError::InvalidTarget("branch name is taken"))?;
    tokio::fs::write(admin.join(CHOSEN), format!("{name}\n{wanted}")).await?;
    // The all-zero old value makes Git refuse a branch that appeared since.
    let absent = "0".repeat(head.len());
    let full = format!("refs/heads/{name}");
    git.run(&["update-ref", &full, head, &absent], None).await?;
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_a_free_name_and_numbers_one_that_clashes() {
        for (wanted, taken, chosen) in [
            ("feat/review", &["main"][..], "feat/review"),
            ("feat/review", &["feat/review"][..], "feat/review-2"),
            ("topic", &["Topic", "topic-2"][..], "topic-3"),
            ("feat/review", &["feat"][..], "feat-review"),
            ("feat", &["feat/review"][..], "feat-2"),
        ] {
            let taken: Vec<String> = taken.iter().map(ToString::to_string).collect();
            assert_eq!(choose(wanted, &taken).as_deref(), Some(chosen));
        }
    }
}
