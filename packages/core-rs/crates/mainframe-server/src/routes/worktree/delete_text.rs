//! The words a refused worktree delete uses for each loss.

use mainframe_services::workspace::RemovalLoss;

pub(super) const GIT_REFUSED: &str = "Git refused to remove this worktree, or its state changed during the delete. Deleting it anyway skips git's checks.";

pub(super) const UNCONFIRMABLE: &str =
    " Mainframe cannot check all of it, so it will not delete this worktree.";

pub(super) const CHANGED: &str = "The worktree changed while it was being deleted, so it was kept.";

pub(super) const STILL_RUNNING: &str =
    "A session in this worktree is still running, so the worktree was kept.";

pub(super) const UNLISTED: &str = "git couldn’t list its ignored files";

pub(super) fn open_sessions(count: usize) -> Option<String> {
    match count {
        0 => None,
        1 => Some("1 open session still uses it".to_string()),
        n => Some(format!("{n} open sessions still use it")),
    }
}

pub(super) fn kept_because(reason: impl std::fmt::Display) -> String {
    format!("The worktree was kept: {reason}.")
}

/// Names each of them: they are gone for good.
pub(super) fn ignored_files(files: &[String]) -> Option<String> {
    let (count, verb) = match files.len() {
        0 => return None,
        1 => ("1 ignored file".to_owned(), "is"),
        n => (format!("{n} ignored files"), "are"),
    };
    Some(format!("{count} {verb} nowhere else: {}", files.join(", ")))
}

pub(super) fn describe(work: &RemovalLoss, branch: &str) -> String {
    match work {
        RemovalLoss::UncommittedChanges(count) => {
            format!(
                "it has uncommitted changes in {}",
                counted(*count as u64, "file")
            )
        }
        RemovalLoss::HiddenEdits => {
            "it has files marked assume-unchanged or skip-worktree, whose edits git does not show"
                .to_string()
        }
        RemovalLoss::WorktreeCommits(count) => format!(
            "its HEAD or a ref of its own has {} that no branch, tag or remote holds",
            counted(*count, "commit")
        ),
        RemovalLoss::BranchCommits(commits) => {
            let newest = commits.first().map_or("", |commit| &commit.subject);
            let verb = if commits.len() == 1 { "is" } else { "are" };
            let more = match commits.len().saturating_sub(1) {
                0 => String::new(),
                more => format!(" and {more} more"),
            };
            format!(
                "branch {branch} has {} that {verb} nowhere else: “{newest}”{more}",
                counted(commits.len() as u64, "commit")
            )
        }
        RemovalLoss::NestedWorktree(path) => {
            format!("worktree {path} is inside it and would be deleted with everything in it")
        }
        RemovalLoss::NestedRepository(path) => format!(
            "repository {path} is inside it, where git does not track its history or edits, and would be deleted with everything in it"
        ),
        RemovalLoss::Submodules => {
            "it contains submodule directories, and work inside them is not checked".to_string()
        }
        RemovalLoss::PausedRebase => {
            "a rebase is paused in it, and its original commits may be held nowhere else"
                .to_string()
        }
        RemovalLoss::Locked => "it is locked".to_string(),
        RemovalLoss::Unreadable => "git could not confirm that it is clean".to_string(),
    }
}

fn counted(count: u64, noun: &str) -> String {
    if count == 1 {
        format!("1 {noun}")
    } else {
        format!("{count} {noun}s")
    }
}
