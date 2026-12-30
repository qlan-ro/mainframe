//! The files a chat links to that git does not keep, and which of them get a copy when the worktree goes.

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::path::{Component, Path, PathBuf};

use mainframe_git::GitTimeout;
use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};

use super::linked_kinds::{Fate, fate, is_built, is_page};
use super::worktree::run_worktree_git;

/// A page names its pictures and styles; one much larger than this is data, not a report.
const MAX_PAGE_BYTES: u64 = 8 * 1024 * 1024;
const PATHS_PER_CALL: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct LinkedFile {
    /// Relative to the worktree.
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LinkedFiles {
    /// A copy of them stays with the chat.
    pub kept: Vec<LinkedFile>,
    /// Secrets and built programs, by path in the worktree. They go with it.
    pub lost: Vec<String>,
}

impl LinkedFiles {
    pub fn add(&mut self, more: Self) {
        self.kept.extend(more.kept);
        self.kept.sort();
        self.kept.dedup();
        self.lost.extend(more.lost);
        self.lost.sort();
        self.lost.dedup();
        let kept: BTreeSet<_> = self.kept.iter().map(|file| &file.path).collect();
        self.lost.retain(|path| !kept.contains(path));
    }

    /// Without the lost programs in the worktree at `root`, which a build makes again.
    pub fn without_built(mut self, root: &str) -> Self {
        let root = Path::new(root);
        self.lost.retain(|path| !is_built(root, Path::new(path)));
        self
    }
}

/// Every path that leads to a worktree. A chat can link to it by any of them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorktreePaths {
    /// With links resolved.
    pub real: String,
    pub others: BTreeSet<String>,
}

impl WorktreePaths {
    /// `known` are the paths its sessions have for it.
    pub async fn of(path: &str, known: impl IntoIterator<Item = String>) -> io::Result<Self> {
        let real = tokio::fs::canonicalize(path).await?;
        let real = real.to_string_lossy().into_owned();
        let mut others: BTreeSet<_> = known.into_iter().collect();
        others.insert(path.to_owned());
        others.remove(&real);
        Ok(Self { real, others })
    }

    /// An absolute `link` relative to the worktree, when it leads into it.
    pub fn inside<'a>(&self, link: &'a Path) -> Option<&'a Path> {
        let mut paths = std::iter::once(&self.real).chain(&self.others);
        paths.find_map(|path| link.strip_prefix(path).ok())
    }
}

/// The files in the worktree that `texts` name and git doesn't track, and what a named page shows.
pub async fn linked_files(worktree: &WorktreePaths, texts: &[String]) -> io::Result<LinkedFiles> {
    find(worktree, texts, Some(Path::new(""))).await
}

/// The same for a chat that works somewhere else: only absolute links lead into the worktree.
pub async fn files_linked_from_outside(
    worktree: &WorktreePaths,
    texts: &[String],
) -> io::Result<LinkedFiles> {
    find(worktree, texts, None).await
}

type Found = BTreeMap<String, Fate>;

/// Where a text links from.
#[derive(Clone, Copy)]
struct Origin<'a> {
    worktree: &'a WorktreePaths,
    /// The folder relative links begin at. Without one they lead nowhere.
    folder: Option<&'a Path>,
    page: bool,
}

/// `start` is the folder relative links begin at.
async fn find(
    worktree: &WorktreePaths,
    texts: &[String],
    start: Option<&Path>,
) -> io::Result<LinkedFiles> {
    let root = Path::new(&worktree.real);
    let mut named = Found::new();
    let chat = Origin {
        worktree,
        folder: start,
        page: false,
    };
    for text in texts {
        collect(text, chat, &mut named).await;
    }
    forget_tracked(&worktree.real, &mut named).await?;
    let mut all = Found::new();
    for (page, _) in named
        .iter()
        .filter(|(path, fate)| **fate == Fate::Stays && is_page(path))
    {
        let at = root.join(page);
        if tokio::fs::metadata(&at).await?.len() <= MAX_PAGE_BYTES {
            let text = String::from_utf8_lossy(&tokio::fs::read(&at).await?).into_owned();
            let from = Origin {
                worktree,
                folder: Some(Path::new(page).parent().unwrap_or(Path::new(""))),
                page: true,
            };
            collect(&text, from, &mut all).await;
        }
    }
    forget_tracked(&worktree.real, &mut all).await?;
    for (path, fate) in named {
        let known = all.entry(path).or_insert(fate);
        *known = fate.min(*known);
    }
    let mut found = LinkedFiles::default();
    for (path, fate) in all {
        match fate {
            Fate::Stays => {
                let size = tokio::fs::metadata(root.join(&path)).await?.len();
                found.kept.push(LinkedFile { path, size });
            }
            Fate::Goes => found.lost.push(path),
        }
    }
    Ok(found)
}

/// Adds every word of `text` that is a file in the worktree.
async fn collect(text: &str, from: Origin<'_>, found: &mut Found) {
    let mut tried = BTreeSet::new();
    for word in words(text) {
        if !tried.insert(word) {
            continue;
        }
        for path in candidates(word) {
            if let Some((path, fate)) = inside(&path, from).await {
                found.insert(path, fate);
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
async fn inside(path: &str, from: Origin<'_>) -> Option<(String, Fate)> {
    let path = Path::new(path);
    let relative = match path.is_absolute() {
        true => from.worktree.inside(path)?.to_path_buf(),
        false => from.folder?.join(path),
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
    let root = Path::new(&from.worktree.real);
    let real = tokio::fs::canonicalize(root.join(&clean)).await.ok()?;
    if !tokio::fs::metadata(&real).await.ok()?.is_file() {
        return None;
    }
    let target = real.strip_prefix(root).ok()?;
    let fate = fate(&clean, from.page)?.max(fate(target, from.page)?);
    Some((clean.to_string_lossy().into_owned(), fate))
}

/// Leaves those of `found` that git doesn't track, ignored or not.
async fn forget_tracked(worktree: &str, found: &mut Found) -> io::Result<()> {
    let paths: Vec<String> = found
        .keys()
        .map(|path| format!(":(top,literal){path}"))
        .collect();
    for part in paths.chunks(PATHS_PER_CALL) {
        let mut args = vec!["ls-files", "-z", "--cached", "--"];
        args.extend(part.iter().map(String::as_str));
        let tracked = run_worktree_git(&args, worktree, GitTimeout::Default)
            .await
            .map_err(io::Error::other)?;
        for path in tracked.split('\0') {
            found.remove(path);
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "linked_files_tests.rs"]
mod tests;
