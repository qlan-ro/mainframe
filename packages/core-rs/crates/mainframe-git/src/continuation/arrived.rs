//! Remembers the new files a move brought. Ignore rules at the destination
//! may match them, and later captures must still see them.

use super::ContinuationResult;
use super::exec::MoveGit;
use super::repo::RepoLayout;

/// In the worktree's admin directory: index entries for `git update-index`.
const RECORD: &str = "mainframe-continuation-files";

/// Records the files `worktree` adds to `index`.
pub(super) async fn record(
    git: &MoveGit,
    layout: &RepoLayout,
    index: &str,
    worktree: &str,
) -> ContinuationResult<()> {
    let added = [
        "diff-tree",
        "-r",
        "-z",
        "--no-renames",
        "--diff-filter=A",
        index,
        worktree,
    ];
    let entries = index_entries(&git.run(&added, None).await?);
    if !entries.is_empty() {
        tokio::fs::write(layout.git_dir.join(RECORD), entries).await?;
    }
    Ok(())
}

/// Turns raw diff records, `:<mode> <mode> <id> <id> A` and a path, into
/// `<mode> <id>\t<path>`. Paths stay bytes, since Git allows any.
fn index_entries(raw: &[u8]) -> Vec<u8> {
    let fields: Vec<&[u8]> = raw.split(|byte| *byte == 0).collect();
    let mut entries = Vec::new();
    for [meta, path] in fields.as_chunks::<2>().0 {
        let meta: Vec<&[u8]> = meta.split(|byte| *byte == b' ').collect();
        if let [_, mode, _, id, _] = meta[..] {
            entries.extend([mode, b" ", id, b"\t", path, b"\0"].concat());
        }
    }
    entries
}

/// Tracks the recorded files in `staged`'s index, so `git add` reads them
/// from disk whether or not they are ignored.
pub(super) async fn track(staged: &MoveGit, layout: &RepoLayout) -> ContinuationResult<()> {
    let entries = match tokio::fs::read(layout.git_dir.join(RECORD)).await {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
    };
    let args = ["update-index", "--add", "--replace", "-z", "--index-info"];
    staged.run(&args, Some(entries)).await?;
    Ok(())
}
