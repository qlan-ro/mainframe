//! Finds work inside submodules that a move would leave behind.

use std::path::Path;

use super::capture::list;
use super::exec::MoveGit;
use super::guard::{Attributes, reject_filtered_paths};
use super::target::exists;
use super::{ContinuationError, ContinuationResult, UnsupportedKind};

const GITLINK: &str = "160000 ";

/// Refuses uncommitted work in any submodule of the checkout `git` runs in,
/// at every depth. Comparing files starts their clean filters, so a
/// submodule with filtered paths is refused before that.
pub(super) async fn reject_dirty_submodules(git: &MoveGit, root: &Path) -> ContinuationResult<()> {
    let submodules = submodules(git).await?;
    if submodules.is_empty() {
        return Ok(());
    }
    for name in &submodules {
        let path = root.join(name);
        // Without its own `.git`, Git would answer for the outer repository.
        if !exists(&path.join(".git")).await? {
            continue;
        }
        let inner = git.at(&path);
        let checked = async {
            let tracked = list(&inner, &["ls-files", "-z"]).await?;
            reject_filtered_paths(&inner, &tracked, Attributes::WorkingTree).await?;
            Box::pin(reject_dirty_submodules(&inner, &path)).await
        };
        checked.await.map_err(|error| inside(name, error))?;
    }
    match dirty(git).await? {
        Some(path) => Err(ContinuationError::UnsupportedEntry {
            path,
            kind: UnsupportedKind::Submodule,
        }),
        None => Ok(()),
    }
}

async fn submodules(git: &MoveGit) -> ContinuationResult<Vec<String>> {
    let entries = list(git, &["ls-files", "-s", "-z"]).await?;
    let links = entries.iter().filter(|entry| entry.starts_with(GITLINK));
    Ok(links
        .filter_map(|entry| entry.split_once('\t'))
        .map(|(_, path)| path.to_owned())
        .collect())
}

/// The first submodule with modified or new files. The options override
/// settings, also the submodule's own, that would hide them.
async fn dirty(git: &MoveGit) -> ContinuationResult<Option<String>> {
    let status = [
        "-c",
        "status.showUntrackedFiles=normal",
        "status",
        "--porcelain=v2",
        "-z",
        "--no-renames",
        "--ignore-submodules=none",
    ];
    let entries = list(git, &status).await?;
    // "1 XY S<c><m><u> mH mI mW hH hI path"
    Ok(entries.iter().find_map(|entry| {
        let mut fields = entry.strip_prefix("1 ")?.splitn(8, ' ');
        let state = fields.nth(1)?;
        let holds_work = state.starts_with('S') && state[1..].contains(['M', 'U']);
        holds_work.then(|| fields.nth(5).map(str::to_owned))?
    }))
}

fn inside(submodule: &str, error: ContinuationError) -> ContinuationError {
    match error {
        ContinuationError::UnsupportedEntry { path, kind } => ContinuationError::UnsupportedEntry {
            path: format!("{submodule}/{path}"),
            kind,
        },
        other => other,
    }
}
