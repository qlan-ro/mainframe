//! Ignored files a person sets up by hand, such as `.env`, that differ from the project's own.

use std::path::Path;

use super::ignored::{default_copies, folder_in_repository};

/// By path in the project: the worktree's version is nowhere else. `None` when git can't list them.
pub async fn changed_copies(project: &str, worktree: &str) -> Option<Vec<String>> {
    let folder = folder_in_repository(project).await.ok()?;
    let inside = Path::new(worktree).join(folder);
    if tokio::fs::metadata(&inside).await.is_err() {
        return Some(Vec::new());
    }
    let mut changed = Vec::new();
    for file in default_copies(inside.to_str()?).await.ok()? {
        let here = tokio::fs::read(inside.join(&file)).await.ok()?;
        // expected: a file made in the worktree has no counterpart
        let there = tokio::fs::read(Path::new(project).join(&file)).await.ok();
        if there.as_deref() != Some(here.as_slice()) {
            changed.push(file);
        }
    }
    Some(changed)
}
