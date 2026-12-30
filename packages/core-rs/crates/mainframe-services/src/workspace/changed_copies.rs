//! Ignored files of a worktree that the project hasn't got, or has otherwise, such as its own `.env`.

use std::collections::BTreeSet;
use std::fs::File;
use std::io::{self, BufRead as _, BufReader};
use std::path::{Path, PathBuf};

use mainframe_git::{GitTimeout, exec_git};

use super::ignored::{every_ignored, folder_in_repository, is_env};
use super::linked_files::LinkedFile;

/// What tools make again by themselves. No work is lost with it.
const MADE_AGAIN: [&str; 13] = [
    ".DS_Store",
    ".build",
    ".expo",
    ".gradle",
    ".husky",
    ".next",
    ".turbo",
    ".venv",
    "DerivedData",
    "Pods",
    "playwright-report",
    "test-results",
    "venv",
];

#[derive(Default)]
struct Candidates {
    files: BTreeSet<PathBuf>,
    /// Folders with too many files to name.
    folders: BTreeSet<PathBuf>,
}

/// By path in the worktree, without `kept`: the worktree's version is nowhere else.
/// `None` when they can't be listed or read.
pub async fn changed_copies(
    project: &str,
    worktree: &str,
    kept: &[LinkedFile],
) -> Option<Vec<String>> {
    let folder = folder_in_repository(project).await.ok()?;
    let args = ["rev-parse", "--show-toplevel"];
    let top = exec_git(&args, project, GitTimeout::Default).await.ok()?;
    let top = PathBuf::from(top.trim_end_matches('\n'));
    let mut found = Candidates::default();
    // Each has a `.worktreeinclude` of its own.
    for folder in BTreeSet::from([PathBuf::new(), folder]) {
        let inside = Path::new(worktree).join(&folder);
        if tokio::fs::metadata(&inside).await.is_err() {
            continue;
        }
        let ignored = every_ignored(inside.to_str()?).await.ok()?;
        let files = ignored.files.into_iter();
        let worth = files.filter(|(file, named)| *named || is_env(file) || !is_made_again(file));
        found.files.extend(worth.map(|(file, _)| folder.join(file)));
        let crowded = ignored.crowded.into_iter();
        let worth = crowded.filter(|crowded| !is_made_again(crowded));
        found
            .folders
            .extend(worth.map(|crowded| folder.join(crowded)));
    }
    for file in kept {
        found.files.remove(Path::new(&file.path));
    }
    let worktree = PathBuf::from(worktree);
    tokio::task::spawn_blocking(move || differing(&top, &worktree, found))
        .await
        .ok()?
        .ok()
}

fn is_made_again(path: &str) -> bool {
    path.ends_with(".tsbuildinfo")
        || path
            .split('/')
            .any(|part| part.ends_with("cache") || MADE_AGAIN.contains(&part))
}

fn differing(project: &Path, worktree: &Path, found: Candidates) -> io::Result<Vec<String>> {
    let mut changed = Vec::new();
    for file in found.files {
        let here = worktree.join(&file);
        // A link only points to a file, which is somewhere else or listed itself.
        if here.symlink_metadata()?.is_file() && !same(&here, &project.join(&file))? {
            changed.push(file.to_string_lossy().into_owned());
        }
    }
    for folder in found.folders {
        if has_more(&worktree.join(&folder), &project.join(&folder))? {
            changed.push(format!("{}/", folder.to_string_lossy()));
        }
    }
    Ok(changed)
}

fn same(here: &Path, there: &Path) -> io::Result<bool> {
    // expected: a file made in the worktree has no counterpart
    if !there.metadata().is_ok_and(|there| there.is_file()) || !same_size(here, there)? {
        return Ok(false);
    }
    let (mut here, mut there) = (
        BufReader::new(File::open(here)?),
        BufReader::new(File::open(there)?),
    );
    loop {
        let (a, b) = (here.fill_buf()?, there.fill_buf()?);
        let read = a.len().min(b.len());
        if a[..read] != b[..read] || (read == 0 && a.len() != b.len()) {
            return Ok(false);
        }
        if read == 0 {
            return Ok(true);
        }
        here.consume(read);
        there.consume(read);
    }
}

fn same_size(here: &Path, there: &Path) -> io::Result<bool> {
    Ok(here.metadata()?.len() == there.metadata()?.len())
}

/// Whether the worktree's folder has a file that the project's hasn't. Sizes decide: there are many.
fn has_more(here: &Path, there: &Path) -> io::Result<bool> {
    let mut waiting = vec![PathBuf::new()];
    while let Some(folder) = waiting.pop() {
        for entry in here.join(&folder).read_dir()? {
            let entry = entry?;
            let path = folder.join(entry.file_name());
            let kind = entry.file_type()?;
            if kind.is_dir() {
                waiting.push(path);
            } else if kind.is_file() {
                let other = there.join(&path);
                if !other.is_file() || !same_size(&here.join(&path), &other)? {
                    return Ok(true);
                }
            }
        }
    }
    Ok(false)
}

#[cfg(test)]
#[path = "changed_copies_tests.rs"]
mod tests;
