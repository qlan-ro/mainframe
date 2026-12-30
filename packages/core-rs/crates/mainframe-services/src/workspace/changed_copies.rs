//! Ignored files of a worktree that the project hasn't got, or has otherwise, such as its own `.env`.

use std::collections::{BTreeSet, HashMap};
use std::fs::File;
use std::io::{self, BufRead as _, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;

use mainframe_git::{GitTimeout, exec_git};
use mainframe_types::sync::LockExt as _;

use super::ignored::{every_ignored, folder_in_repository, is_env};
use super::linked_files::LinkedFiles;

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

/// By path in the worktree: the version there is nowhere else. Without what the chats keep, and with
/// what they link to that goes. `None` when they can't be listed or read.
pub async fn changed_copies(
    project: &str,
    worktree: &str,
    linked: &LinkedFiles,
) -> Option<Vec<String>> {
    // A bare repository has no copy of any ignored file.
    let (top, folder) = match has_checkout(project).await? {
        true => {
            let args = ["rev-parse", "--show-toplevel"];
            let top = exec_git(&args, project, GitTimeout::Default).await.ok()?;
            let folder = folder_in_repository(project).await.ok()?;
            (Some(PathBuf::from(top.trim_end_matches('\n'))), folder)
        }
        false => (None, PathBuf::new()),
    };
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
    found.files.extend(linked.lost.iter().map(PathBuf::from));
    for file in &linked.kept {
        found.files.remove(Path::new(&file.path));
    }
    let worktree = PathBuf::from(worktree);
    tokio::task::spawn_blocking(move || differing(top.as_deref(), &worktree, found))
        .await
        .ok()?
        .ok()
}

/// False for a bare repository. `None` when git can't tell.
pub async fn has_checkout(project: &str) -> Option<bool> {
    let args = ["rev-parse", "--is-inside-work-tree"];
    let answer = exec_git(&args, project, GitTimeout::Default).await.ok()?;
    Some(answer.trim() == "true")
}

fn is_made_again(path: &str) -> bool {
    path.ends_with(".tsbuildinfo")
        || path
            .split('/')
            .any(|part| part.ends_with("cache") || MADE_AGAIN.contains(&part))
}

fn differing(
    project: Option<&Path>,
    worktree: &Path,
    found: Candidates,
) -> io::Result<Vec<String>> {
    let mut changed = Vec::new();
    for file in found.files {
        let here = worktree.join(&file);
        // A link only points to a file, which is somewhere else or listed itself.
        if here.symlink_metadata()?.is_file() && !same(&here, project, &file)? {
            changed.push(file.to_string_lossy().into_owned());
        }
    }
    for folder in found.folders {
        if has_more(worktree, project, folder.clone())? {
            changed.push(format!("{}/", folder.to_string_lossy()));
        }
    }
    Ok(changed)
}

/// The size and time of a file and of its counterpart.
type Seen = [(u64, SystemTime); 2];

/// Files found to be the same: a delete asks several times about folders that can be large.
static KNOWN_SAME: LazyLock<Mutex<HashMap<[PathBuf; 2], Seen>>> = LazyLock::new(Mutex::default);
const MAX_KNOWN: usize = 50_000;

/// Whether `project` has `file` with the same contents as `here`. Files it found to be the same
/// are not read again while their sizes and times stay as they were.
fn same(here: &Path, project: Option<&Path>, file: &Path) -> io::Result<bool> {
    let Some(there) = project.map(|project| project.join(file)) else {
        return Ok(false);
    };
    // expected: a file made in the worktree has no counterpart
    let Some(other) = there.metadata().ok().filter(|other| other.is_file()) else {
        return Ok(false);
    };
    let own = here.metadata()?;
    if other.len() != own.len() {
        return Ok(false);
    }
    let seen = [
        (own.len(), own.modified()?),
        (other.len(), other.modified()?),
    ];
    let pair = [here.to_path_buf(), there];
    if KNOWN_SAME.lock_recover().get(&pair) == Some(&seen) {
        return Ok(true);
    }
    let equal = same_contents(&pair)?;
    if equal {
        let mut known = KNOWN_SAME.lock_recover();
        if known.len() >= MAX_KNOWN {
            known.clear();
        }
        known.insert(pair, seen);
    }
    Ok(equal)
}

fn same_contents([here, there]: &[PathBuf; 2]) -> io::Result<bool> {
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

/// Whether `folder` has a file in the worktree that the project lacks or has otherwise.
fn has_more(worktree: &Path, project: Option<&Path>, folder: PathBuf) -> io::Result<bool> {
    let mut waiting = vec![folder];
    while let Some(folder) = waiting.pop() {
        for entry in worktree.join(&folder).read_dir()? {
            let entry = entry?;
            let path = folder.join(entry.file_name());
            let kind = entry.file_type()?;
            if kind.is_dir() {
                waiting.push(path);
            } else if kind.is_file() && !same(&worktree.join(&path), project, &path)? {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

#[cfg(test)]
#[path = "changed_copies_tests.rs"]
mod tests;
