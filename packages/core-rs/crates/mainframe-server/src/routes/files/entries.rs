//! Directory entries for the project tree and the filesystem browser.

use std::path::Path;

use serde::Serialize;

const TREE_HIDDEN: &[&str] = &[".git"];

/// A tree / browse directory entry (`{ name, type, path }`).
#[derive(Serialize)]
pub(super) struct FsEntry {
    pub(super) name: String,
    #[serde(rename = "type")]
    pub(super) entry_type: &'static str,
    pub(super) path: String,
}

pub(super) async fn read_dir_entries(full: &str, base: &str) -> Option<Vec<FsEntry>> {
    // The resolved directory uses the physical path even if the project root is a symlink.
    let root = tokio::fs::canonicalize(base).await.ok()?;
    let directory = Path::new(full).strip_prefix(root).ok()?;
    let mut read_dir = tokio::fs::read_dir(full).await.ok()?;
    let mut entries: Vec<FsEntry> = Vec::new();
    while let Ok(Some(entry)) = read_dir.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        if TREE_HIDDEN.contains(&name.as_str()) {
            continue;
        }
        let entry_path = Path::new(full).join(&name);
        let Some(entry_type) = entry_dir_or_file(&entry, &entry_path).await else {
            continue; // broken symlink / race
        };
        entries.push(FsEntry {
            path: directory.join(&name).to_string_lossy().into_owned(),
            name,
            entry_type,
        });
    }
    sort_entries(&mut entries);
    Some(entries)
}

/// Classify a dirent as `"file"`/`"directory"`, resolving symlinks via a
/// following `metadata` call; `None` when the (symlinked) target is unreachable.
pub(super) async fn entry_dir_or_file(
    entry: &tokio::fs::DirEntry,
    entry_path: &Path,
) -> Option<&'static str> {
    let ft = entry.file_type().await.ok()?;
    let is_dir = if ft.is_symlink() {
        tokio::fs::metadata(entry_path).await.ok()?.is_dir()
    } else {
        ft.is_dir()
    };
    Some(if is_dir { "directory" } else { "file" })
}

pub(super) fn sort_entries(entries: &mut [FsEntry]) {
    entries.sort_by(|a, b| match (a.entry_type, b.entry_type) {
        ("directory", "file") => std::cmp::Ordering::Less,
        ("file", "directory") => std::cmp::Ordering::Greater,
        _ => a.name.cmp(&b.name),
    });
}
