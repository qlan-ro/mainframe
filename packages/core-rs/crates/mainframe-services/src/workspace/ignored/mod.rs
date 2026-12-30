//! The files Git ignores in a project, such as `.env.local`: a new worktree
//! starts without them, so the ones a person named are copied into it.

mod copy;
mod include;

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use mainframe_git::{GitExecError, GitTimeout, exec_git};

pub use copy::{CopyFailure, copy_ignored};
pub use include::keep_ignored;

/// Which files to copy, in the project itself. Claude Code reads it too.
pub const INCLUDE_FILE: &str = ".worktreeinclude";

/// A folder with more ignored files than this is output or packages.
const MAX_IN_FOLDER: usize = 20;
const MAX_LISTED: usize = 200;
const PACKAGES: &str = "node_modules";
const OUTPUT: [&str; 8] = [
    PACKAGES,
    "dist",
    "build",
    "out",
    "target",
    "vendor",
    "coverage",
    "__pycache__",
];

/// Each ignored file a person could want, by its path in the project, and
/// whether a new worktree gets it: what `.worktreeinclude` names, or the
/// `.env` files when there is no such file.
pub async fn ignored_files(project: &str) -> Result<BTreeMap<String, bool>, GitExecError> {
    let mut files = every_ignored(project).await?.files;
    while files.len() > MAX_LISTED {
        let Some(last) = files.iter().rfind(|(_, copied)| !**copied) else {
            break;
        };
        let last = last.0.clone();
        files.remove(&last);
    }
    Ok(files)
}

pub(super) struct Ignored {
    /// As [`ignored_files`] names them, however many there are.
    pub files: BTreeMap<String, bool>,
    /// Ignored folders with more than [`MAX_IN_FOLDER`] files, which `files` leaves out.
    pub crowded: Vec<String>,
}

pub(super) async fn every_ignored(project: &str) -> Result<Ignored, GitExecError> {
    let root = Path::new(project);
    let (mut files, mut crowded) = (BTreeMap::new(), Vec::new());
    let mut args = vec!["ls-files", "-z", "--others", "--ignored"];
    args.extend(["--exclude-standard", "--directory"]);
    let out = exec_git(&args, project, GitTimeout::Default).await?;
    for entry in split(&out) {
        match entry.strip_suffix('/') {
            None => {
                files.insert(entry, false);
            }
            // Git names the project itself too when it ignores all of it.
            Some(".") => {}
            Some(folder) if !is_output(folder) => match files_in(root, folder).await {
                Some(inside) => files.extend(inside.into_iter().map(|file| (file, false))),
                None => crowded.push(folder.to_owned()),
            },
            Some(_) => {}
        }
    }
    let kept = kept_files(project).await?;
    match &kept {
        Some(kept) => files.extend(kept.iter().map(|file| (file.clone(), true))),
        None => {
            for (file, copied) in &mut files {
                *copied = is_env(file);
            }
        }
    }
    Ok(Ignored { files, crowded })
}

/// The files a new worktree gets when nobody says which.
pub async fn default_copies(project: &str) -> Result<Vec<String>, GitExecError> {
    let files = ignored_files(project).await?;
    let copied = files.into_iter().filter(|(_, copied)| *copied);
    Ok(copied.map(|(file, _)| file).collect())
}

pub(super) fn is_env(file: &str) -> bool {
    file.rsplit('/')
        .next()
        .is_some_and(|name| name.starts_with(".env"))
}

fn is_output(folder: &str) -> bool {
    let mut parts = folder.split('/');
    folder == ".git" || parts.any(|part| OUTPUT.contains(&part))
}

async fn has_include_file(project: &str) -> bool {
    let path = Path::new(project).join(INCLUDE_FILE);
    tokio::fs::try_exists(path).await.unwrap_or(false)
}

/// The ignored files `.worktreeinclude` names, `None` without that file.
async fn kept_files(project: &str) -> Result<Option<HashSet<String>>, GitExecError> {
    if !has_include_file(project).await {
        return Ok(None);
    }
    let git_dir = exec_git(
        &["rev-parse", "--absolute-git-dir"],
        project,
        GitTimeout::Default,
    )
    .await?;
    // The project as the top level, so a project below its repository's root
    // has its patterns read from its own folder.
    let git_dir = format!("--git-dir={}", git_dir.trim_end_matches('\n'));
    let from = format!("--exclude-from={INCLUDE_FILE}");
    let mut args = vec![git_dir.as_str(), "--work-tree=."];
    args.extend(["ls-files", "-z", "--others", "--ignored", &from]);
    let out = exec_git(&args, project, GitTimeout::Default).await?;
    let named = split(&out).filter(|file| !file.split('/').any(|part| part == PACKAGES));
    only_ignored(project, named.collect()).await.map(Some)
}

/// `project`'s folder below the root of its repository, so also of a worktree.
/// Empty for a project that is the repository.
pub async fn folder_in_repository(project: &str) -> Result<PathBuf, GitExecError> {
    let args = ["rev-parse", "--show-prefix"];
    let folder = exec_git(&args, project, GitTimeout::Default).await?;
    let folder = folder.trim_end_matches('\n').trim_end_matches('/');
    Ok(PathBuf::from(folder))
}

/// Those of `files` that Git ignores and does not track.
async fn only_ignored(project: &str, files: Vec<String>) -> Result<HashSet<String>, GitExecError> {
    let mut kept = HashSet::new();
    // In batches: the paths are arguments, which have a limit.
    for batch in files.chunks(200) {
        let mut args = vec!["--literal-pathspecs", "ls-files", "-z", "--others"];
        args.extend(["--ignored", "--exclude-standard", "--"]);
        args.extend(batch.iter().map(String::as_str));
        let out = exec_git(&args, project, GitTimeout::Default).await?;
        kept.extend(split(&out));
    }
    Ok(kept)
}

fn split(out: &str) -> impl Iterator<Item = String> + '_ {
    out.split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_owned)
}

/// The files of a folder that is ignored as a whole. `None` when it holds many.
async fn files_in(root: &Path, folder: &str) -> Option<Vec<String>> {
    let mut found = Vec::new();
    let mut waiting = vec![PathBuf::from(folder)];
    while let Some(folder) = waiting.pop() {
        let Ok(mut entries) = tokio::fs::read_dir(root.join(&folder)).await else {
            continue;
        };
        while let Ok(Some(entry)) = entries.next_entry().await {
            let path = folder.join(entry.file_name());
            // `file_type` does not follow a link.
            match entry.file_type().await {
                // A repository of its own, such as another worktree.
                _ if entry.file_name() == ".git" => return Some(Vec::new()),
                Ok(kind) if kind.is_dir() && !is_output(&path.to_string_lossy()) => {
                    waiting.push(path);
                }
                Ok(kind) if kind.is_file() => found.push(path.to_string_lossy().into_owned()),
                _ => {}
            }
            if found.len() + waiting.len() > MAX_IN_FOLDER {
                return None;
            }
        }
    }
    Some(found)
}

#[cfg(test)]
mod tests;
