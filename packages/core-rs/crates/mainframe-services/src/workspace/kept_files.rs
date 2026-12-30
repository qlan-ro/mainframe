//! The copies a chat keeps of what it links to in worktrees that were deleted since.

use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

use super::linked_files::{LinkedFile, WorktreePaths};

const MAX_COPY_BYTES: u64 = 500 * 1024 * 1024;

/// Two worktrees with links in the same chat can go at once.
static NOTING: Mutex<()> = Mutex::const_new(());

/// A deleted worktree the chat has copies from.
#[derive(Serialize, Deserialize)]
struct Noted {
    worktree: WorktreePaths,
    /// The chat worked in it, so its relative links lead there too.
    own: bool,
}

/// Copies `files` into `kept`, apart from those of other worktrees, and notes where they come from.
/// Fails before the first copy when they are too large.
pub async fn keep_files(
    worktree: &WorktreePaths,
    own: bool,
    files: &[LinkedFile],
    kept: &Path,
) -> io::Result<()> {
    if files.iter().map(|file| file.size).sum::<u64>() > MAX_COPY_BYTES {
        return Err(io::Error::other("the linked files are too large to keep"));
    }
    let from = Path::new(&worktree.real);
    let copies = kept.join(folder_of(worktree));
    for file in files {
        let (at, to) = (from.join(&file.path), copies.join(&file.path));
        if let Some(folder) = to.parent() {
            tokio::fs::create_dir_all(folder).await?;
        }
        let part = copies.join(".part");
        let copied = tokio::fs::copy(&at, &part).await?;
        if copied != tokio::fs::metadata(&at).await?.len() {
            return Err(io::Error::other(
                "a linked file changed while it was copied",
            ));
        }
        tokio::fs::rename(&part, &to).await?;
    }
    note(worktree, own, kept).await
}

/// Where in `kept` a copy of what `link` led to can be, from the worktree deleted last to the first.
pub async fn kept_copies(kept: &Path, link: &Path) -> Vec<PathBuf> {
    let noted = match noted(kept).await {
        Ok(noted) => noted,
        Err(error) => {
            tracing::warn!(%error, note = %note_of(kept).display(), "could not read which worktrees the kept files come from");
            return Vec::new();
        }
    };
    let copy = |Noted { worktree, own }: &Noted| {
        let inside = match link.is_absolute() {
            true => worktree.inside(link)?,
            false => own.then_some(link)?,
        };
        Some(folder_of(worktree).join(inside))
    };
    noted.iter().rev().filter_map(copy).collect()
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

/// Relative to the chat's folder.
fn folder_of(worktree: &WorktreePaths) -> PathBuf {
    let path = Path::new(&worktree.real);
    path.strip_prefix("/").unwrap_or(path).to_path_buf()
}

/// Beside the copies, so it can't take the name of one.
fn note_of(kept: &Path) -> PathBuf {
    let mut note = kept.as_os_str().to_owned();
    note.push(".worktrees.json");
    note.into()
}

async fn noted(kept: &Path) -> io::Result<Vec<Noted>> {
    match tokio::fs::read(note_of(kept)).await {
        Ok(note) => Ok(serde_json::from_slice(&note)?),
        // expected: most chats have no kept files
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(error),
    }
}

/// Outlives the chat's own record of its worktree.
async fn note(worktree: &WorktreePaths, own: bool, kept: &Path) -> io::Result<()> {
    let _one_at_a_time = NOTING.lock().await;
    let mut all = noted(kept).await?;
    let mut now = Noted {
        worktree: worktree.clone(),
        own,
    };
    // A worktree made again at the same path.
    all.retain(|before| {
        let same = before.worktree.real == worktree.real;
        if same {
            now.own |= before.own;
            now.worktree.others.extend(before.worktree.others.clone());
        }
        !same
    });
    all.push(now);
    mainframe_runtime::fs::save_file(&note_of(kept), &serde_json::to_vec(&all)?).await
}
