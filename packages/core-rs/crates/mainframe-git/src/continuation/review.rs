//! The fingerprint and the member-facing review of a captured snapshot.

use sha2::{Digest, Sha256};

use super::capture::{Snapshot, list};
use super::exec::{MoveGit, split_nul};
use super::{
    ChangeKind, CommitSummary, ContinuationManifest, ContinuationResult, FORMAT_VERSION,
    FileChange, Listing, MAX_REVIEW_ITEMS,
};

/// SHA-256 over the format, base, `HEAD` and both trees, which identify every
/// carried commit and file byte.
pub(super) fn fingerprint(object_format: &str, base: &str, snapshot: &Snapshot) -> String {
    let text = format!(
        "mainframe-continuation/{FORMAT_VERSION}\nformat {object_format}\nbase {base}\nhead {}\nindex {}\nworktree {}\n",
        snapshot.head, snapshot.index_tree, snapshot.worktree_tree
    );
    hex::encode(Sha256::digest(text.as_bytes()))
}

pub(super) fn manifest_fingerprint(manifest: &ContinuationManifest) -> String {
    let snapshot = Snapshot {
        head: manifest.head.clone(),
        index_tree: manifest.index_tree.clone(),
        worktree_tree: manifest.worktree_tree.clone(),
    };
    fingerprint(&manifest.object_format, &manifest.base, &snapshot)
}

pub(super) fn capped<T>(mut items: Vec<T>) -> Listing<T> {
    let total = items.len();
    items.truncate(MAX_REVIEW_ITEMS);
    Listing { items, total }
}

pub(super) async fn commits(
    git: &MoveGit,
    base: &str,
    head: &str,
) -> ContinuationResult<Listing<CommitSummary>> {
    let range = format!("{base}..{head}");
    let count = git.text(&["rev-list", "--count", &range]).await?;
    let limit = format!("--max-count={MAX_REVIEW_ITEMS}");
    let log = [
        "log",
        "-z",
        "--no-show-signature",
        "--format=%H%x1f%s",
        &limit,
        &range,
    ];
    let out = git.run(&log, None).await?;
    let items = split_nul(&out)
        .into_iter()
        .filter_map(|record| {
            let (sha, subject) = record.trim_start_matches('\n').split_once('\x1f')?;
            Some(CommitSummary {
                sha: sha.to_string(),
                subject: subject.to_string(),
            })
        })
        .collect();
    Ok(Listing {
        items,
        total: count.trim().parse().unwrap_or_default(),
    })
}

pub(super) async fn changes(
    git: &MoveGit,
    from: &str,
    to: &str,
) -> ContinuationResult<Vec<FileChange>> {
    let out = git
        .run(
            &[
                "diff-tree",
                "-r",
                "-z",
                "--no-renames",
                "--name-status",
                from,
                to,
            ],
            None,
        )
        .await?;
    let fields = split_nul(&out);
    Ok(fields
        .chunks(2)
        .filter_map(|pair| {
            let [status, path] = pair else { return None };
            let kind = match status.as_str() {
                "A" => ChangeKind::Added,
                "D" => ChangeKind::Deleted,
                "T" => ChangeKind::TypeChanged,
                _ => ChangeKind::Modified,
            };
            Some(FileChange {
                kind,
                path: path.clone(),
            })
        })
        .collect())
}

/// Ignored paths the move leaves behind, with ignored directories collapsed.
pub(super) async fn ignored(git: &MoveGit) -> ContinuationResult<Listing<String>> {
    let args = [
        "ls-files",
        "-z",
        "--others",
        "--ignored",
        "--exclude-standard",
        "--directory",
    ];
    Ok(capped(list(git, &args).await?))
}

pub(super) async fn branch(git: &MoveGit) -> Option<String> {
    let out = git
        .text(&["symbolic-ref", "--quiet", "--short", "HEAD"])
        .await
        .ok()?;
    Some(out.trim().to_string()).filter(|name| !name.is_empty())
}
