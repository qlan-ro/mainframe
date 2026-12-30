//! The files a chat links to that git does not keep, and the copy of them that outlives the worktree.

use std::collections::BTreeSet;
use std::io;
use std::path::{Component, Path, PathBuf};

use mainframe_git::GitTimeout;
use percent_encoding::percent_decode_str;
use serde::Serialize;

use super::ignored::is_env;
use super::worktree::run_worktree_git;

/// A page names its pictures and styles; one much larger than this is data, not a report.
const MAX_PAGE_BYTES: u64 = 8 * 1024 * 1024;
const MAX_COPY_BYTES: u64 = 500 * 1024 * 1024;
const PATHS_PER_CALL: usize = 200;
/// Folders that packages and builds fill. What is in them can be made again.
const MADE: [&str; 2] = ["node_modules", "target"];

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct LinkedFile {
    /// Relative to the worktree.
    pub path: String,
    pub size: u64,
}

/// The files in the worktree that `texts` name and git doesn't track, and what a named page shows.
pub async fn linked_files(worktree: &str, texts: &[String]) -> io::Result<Vec<LinkedFile>> {
    find(worktree, texts, Some(Path::new(""))).await
}

/// The same for a chat that works somewhere else: only absolute links lead into the worktree.
pub async fn files_linked_from_outside(
    worktree: &str,
    texts: &[String],
) -> io::Result<Vec<LinkedFile>> {
    find(worktree, texts, None).await
}

/// `start` is the folder relative links begin at.
async fn find(
    worktree: &str,
    texts: &[String],
    start: Option<&Path>,
) -> io::Result<Vec<LinkedFile>> {
    let root = tokio::fs::canonicalize(worktree).await?;
    let bases = [Path::new(worktree), root.as_path()];
    let mut named = BTreeSet::new();
    for text in texts {
        collect(text, &bases, start, &mut named).await;
    }
    let mut files = untracked(worktree, &named).await?;
    let mut shown = BTreeSet::new();
    for page in files.iter().filter(|path| is_page(path)) {
        let at = root.join(page);
        if tokio::fs::metadata(&at).await?.len() <= MAX_PAGE_BYTES {
            let text = String::from_utf8_lossy(&tokio::fs::read(&at).await?).into_owned();
            let folder = Path::new(page).parent().unwrap_or(Path::new(""));
            collect(&text, &bases, Some(folder), &mut shown).await;
        }
    }
    files.extend(untracked(worktree, &shown).await?);
    let mut found = Vec::new();
    for path in files {
        let size = tokio::fs::metadata(root.join(&path)).await?.len();
        found.push(LinkedFile { path, size });
    }
    Ok(found)
}

/// Copies `files` from the worktree into `kept`. Fails before the first copy when they are too large.
pub async fn keep_files(worktree: &str, files: &[LinkedFile], kept: &Path) -> io::Result<()> {
    if files.iter().map(|file| file.size).sum::<u64>() > MAX_COPY_BYTES {
        return Err(io::Error::other("the linked files are too large to keep"));
    }
    for file in files {
        let to = kept.join(&file.path);
        if let Some(folder) = to.parent() {
            tokio::fs::create_dir_all(folder).await?;
        }
        let part = kept.join(".part");
        let copied = tokio::fs::copy(Path::new(worktree).join(&file.path), &part).await?;
        let size = tokio::fs::metadata(Path::new(worktree).join(&file.path))
            .await?
            .len();
        if copied != size {
            return Err(io::Error::other(
                "a linked file changed while it was copied",
            ));
        }
        tokio::fs::rename(&part, &to).await?;
    }
    Ok(())
}

/// Where a chat keeps what it links to in the worktree of another session, by its old absolute path.
pub fn passed_on_from(kept: &Path, path: &Path) -> PathBuf {
    kept.join(".worktrees")
        .join(path.strip_prefix("/").unwrap_or(path))
}

/// Beside the copies, so it can't take the name of one.
fn note_of(kept: &Path) -> PathBuf {
    let mut note = kept.as_os_str().to_owned();
    note.push(".worktree");
    note.into()
}

/// Notes where the chat's links point, which outlives the chat's own record of its worktree.
pub async fn note_worktree(kept: &Path, worktree: &str) -> io::Result<()> {
    tokio::fs::write(note_of(kept), worktree).await
}

/// The deleted worktree the files in `kept` come from. `None` when nothing was kept.
pub async fn noted_worktree(kept: &Path) -> Option<String> {
    // expected: most chats have no kept files
    tokio::fs::read_to_string(note_of(kept)).await.ok()
}

/// Deletes the copies and the note.
pub async fn forget_files(kept: &Path) -> io::Result<()> {
    let gone = |done: io::Result<()>| match done {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    };
    gone(tokio::fs::remove_file(note_of(kept)).await)?;
    gone(tokio::fs::remove_dir_all(kept).await)
}

/// Whether the file is worth a copy: no secrets, and nothing a build makes again.
fn is_kept(path: &Path) -> bool {
    let made = |part: Component| MADE.iter().any(|folder| part.as_os_str() == *folder);
    !is_env(&path.to_string_lossy()) && !path.components().any(made)
}

fn is_page(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    [".html", ".htm", ".md"]
        .iter()
        .any(|end| path.ends_with(end))
}

/// Adds every word of `text` that is a file inside one of `bases`, whose links start at `folder`.
async fn collect(text: &str, bases: &[&Path], folder: Option<&Path>, found: &mut BTreeSet<String>) {
    let mut tried = BTreeSet::new();
    for word in words(text) {
        if !tried.insert(word) {
            continue;
        }
        for path in candidates(word) {
            if let Some(path) = inside(&path, bases, folder).await {
                found.insert(path);
                break;
            }
        }
    }
}

/// Text between quotes, brackets and spaces. A link target with spaces is taken whole as well.
fn words(text: &str) -> impl Iterator<Item = &str> {
    let split = |c: char| c.is_whitespace() || "\"'“”‘’<>()[]`*|".contains(c);
    let whole = text.split(['(', ')', '<', '>', '`', '"', '\n']);
    text.split(split)
        .chain(whole)
        .map(|word| {
            word.trim()
                .trim_end_matches(['.', ',', ';', ':', '!', '?', '…'])
        })
        .filter(|word| word.len() > 2 && word.len() < 1024 && word.contains(['.', '/']))
        .filter(|word| !word.contains("://") || word.starts_with("file://"))
}

/// The word as it is, without a line number or anchor, and with `%20` read as a space.
fn candidates(word: &str) -> Vec<String> {
    let word = word.strip_prefix("file://localhost").unwrap_or(word);
    let word = word.strip_prefix("file://").unwrap_or(word);
    let plain = word.split(['#', '?']).next().unwrap_or(word);
    let digits = |c: char| c.is_ascii_digit() || c == ':';
    let unnumbered = plain.trim_end_matches(digits);
    let mut all = Vec::new();
    for path in [word, plain, unnumbered] {
        let decoded = percent_decode_str(path).decode_utf8_lossy().into_owned();
        for path in [path.to_string(), decoded] {
            if !path.is_empty() && !all.contains(&path) {
                all.push(path);
            }
        }
    }
    all
}

/// `path` relative to the worktree, when it is a file there and not a link out of it.
async fn inside(path: &str, bases: &[&Path], folder: Option<&Path>) -> Option<String> {
    let [given, root] = bases else { return None };
    let path = Path::new(path);
    let relative = match path.is_absolute() {
        true => path
            .strip_prefix(given)
            .or_else(|_| path.strip_prefix(root))
            .ok()?
            .to_path_buf(),
        false => folder?.join(path),
    };
    let mut clean = PathBuf::new();
    for part in relative.components() {
        match part {
            Component::Normal(name) => clean.push(name),
            Component::CurDir => {}
            Component::ParentDir if clean.pop() => {}
            _ => return None,
        }
    }
    let real = tokio::fs::canonicalize(root.join(&clean)).await.ok()?;
    let is_file = tokio::fs::metadata(&real).await.ok()?.is_file();
    let target = real.strip_prefix(root).ok()?;
    (is_file && is_kept(&clean) && is_kept(target)).then(|| clean.to_string_lossy().into_owned())
}

/// Those of `paths` git doesn't track, ignored or not.
async fn untracked(worktree: &str, paths: &BTreeSet<String>) -> io::Result<BTreeSet<String>> {
    let mut found = BTreeSet::new();
    let paths: Vec<String> = paths
        .iter()
        .map(|path| format!(":(top,literal){path}"))
        .collect();
    for part in paths.chunks(PATHS_PER_CALL) {
        let mut args = vec!["ls-files", "-z", "--cached", "--"];
        args.extend(part.iter().map(String::as_str));
        let tracked = run_worktree_git(&args, worktree, GitTimeout::Default)
            .await
            .map_err(io::Error::other)?;
        let tracked: BTreeSet<&str> = tracked.split('\0').collect();
        found.extend(
            part.iter()
                .filter_map(|spec| spec.strip_prefix(":(top,literal)"))
                .filter(|path| !tracked.contains(path))
                .map(str::to_string),
        );
    }
    Ok(found)
}

#[cfg(test)]
#[path = "linked_files_tests.rs"]
mod tests;
