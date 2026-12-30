//! What a folder takes on disk, and what the disk has left.

use std::collections::HashMap;
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FolderSpace {
    /// What deleting the folder gives back: a file with another name outside it doesn't count.
    pub bytes: u64,
    /// When a file in it last changed. `None` for a folder without files.
    pub changed: Option<SystemTime>,
}

pub async fn folder_space(folder: &str) -> io::Result<FolderSpace> {
    let folder = PathBuf::from(folder);
    tokio::task::spawn_blocking(move || measure(folder))
        .await
        .map_err(io::Error::other)?
}

/// What a person without special rights can still write on the disk that holds `path`.
pub fn free_space(path: &Path) -> io::Result<u64> {
    let disk = rustix::fs::statvfs(path)?;
    Ok(disk.f_bavail.saturating_mul(disk.f_frsize))
}

const BLOCK: u64 = 512;

fn measure(folder: PathBuf) -> io::Result<FolderSpace> {
    let mut space = FolderSpace {
        bytes: 0,
        changed: None,
    };
    let mut names_seen: HashMap<(u64, u64), u64> = HashMap::new();
    let mut folders = vec![folder];
    while let Some(folder) = folders.pop() {
        let Some(entries) = unless_gone(std::fs::read_dir(&folder))? else {
            continue;
        };
        for entry in entries {
            let entry = entry?;
            let Some(file) = unless_gone(entry.metadata())? else {
                continue;
            };
            if file.is_dir() {
                space.bytes += file.blocks() * BLOCK;
                folders.push(entry.path());
                continue;
            }
            space.changed = space.changed.max(file.modified().ok());
            if file.nlink() > 1 {
                let seen = names_seen.entry((file.dev(), file.ino())).or_default();
                *seen += 1;
                if *seen < file.nlink() {
                    continue;
                }
            }
            space.bytes += file.blocks() * BLOCK;
        }
    }
    Ok(space)
}

/// Builds delete files while the folder is read.
fn unless_gone<T>(read: io::Result<T>) -> io::Result<Option<T>> {
    match read {
        Ok(value) => Ok(Some(value)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_file_shared_with_a_folder_outside_frees_nothing() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("worktree");
        std::fs::create_dir_all(folder.join("deps")).unwrap();
        let path = folder.to_str().unwrap();
        let empty = folder_space(path).await.unwrap();
        assert_eq!(empty.changed, None);

        let block = vec![1u8; 1 << 20];
        std::fs::write(root.path().join("store"), &block).unwrap();
        std::fs::hard_link(root.path().join("store"), folder.join("deps/shared")).unwrap();
        assert_eq!(folder_space(path).await.unwrap().bytes, empty.bytes);

        std::fs::write(folder.join("built"), &block).unwrap();
        std::fs::hard_link(folder.join("built"), folder.join("deps/built")).unwrap();
        let full = folder_space(path).await.unwrap();
        let grown = full.bytes - empty.bytes;
        assert!((1 << 20..2 << 20).contains(&grown), "{grown}");
        assert!(full.changed.is_some());
    }
}
