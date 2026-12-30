//! Mainframe's own data and config folders. The routes that read or write files
//! leave them out, except for what a chat shows from there.

use std::io;
use std::os::unix::fs::MetadataExt as _;
use std::path::{Path, PathBuf};

use axum::http::StatusCode;
use mainframe_automations::ports::FileGuard;

use crate::respond::ApiError;

/// Files sent with a message, files kept from a deleted worktree, the folders of chats without a project, and
/// images Codex made.
const SHOWN: [&str; 4] = [
    "attachments",
    "scratch",
    KEPT,
    "codex-home/generated_images",
];
const KEPT: &str = "kept-files";

/// Where the files a chat links to stay once its worktree is deleted.
pub(crate) fn kept_files_dir(data_dir: &Path, chat_id: &str) -> PathBuf {
    data_dir.join(KEPT).join(chat_id)
}

/// A folder's device and inode. A path has several spellings on a file system
/// that ignores case, a folder has one identity.
type Identity = (u64, u64);

fn identity(metadata: io::Result<std::fs::Metadata>) -> Option<Identity> {
    metadata.ok().map(|found| (found.dev(), found.ino()))
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct OwnFiles(Vec<PathBuf>);

impl OwnFiles {
    pub fn new(folders: impl IntoIterator<Item = PathBuf>) -> Self {
        Self(folders.into_iter().collect())
    }

    fn roots(&self) -> Vec<Identity> {
        let found = self.0.iter().map(|root| identity(root.metadata()));
        found.flatten().collect()
    }

    /// Whether `path` is one of these folders or inside one. Its symlinks have
    /// to be resolved already. Blocking.
    pub(crate) fn holds(&self, path: &Path) -> bool {
        let roots = self.roots();
        let shown = self.0.iter().flat_map(|root| SHOWN.map(|to| root.join(to)));
        // A link here could point anywhere, so it exempts nothing.
        let shown: Vec<_> = shown
            .filter_map(|folder| identity(folder.symlink_metadata()))
            .collect();
        for folder in path.ancestors() {
            let Some(id) = identity(folder.metadata()) else {
                continue;
            };
            if shown.contains(&id) {
                return false;
            }
            if roots.contains(&id) {
                return true;
            }
        }
        false
    }

    /// Refuses a resolved `path` that [`Self::holds`] covers.
    pub(crate) async fn check(&self, path: impl Into<PathBuf>) -> Result<(), ApiError> {
        let (own, path) = (self.clone(), path.into());
        let held = tokio::task::spawn_blocking(move || own.holds(&path))
            .await
            .map_err(|err| ApiError::internal("check a file's folder", err))?;
        if held { Err(refused()) } else { Ok(()) }
    }

    /// For a directory walk: whether a folder it comes to is one of these.
    pub(crate) fn root_test(&self) -> impl Fn(&Path) -> bool + Send + Sync + 'static {
        let roots = self.roots();
        move |folder| identity(folder.symlink_metadata()).is_some_and(|id| roots.contains(&id))
    }
}

impl FileGuard for OwnFiles {
    fn refuses(&self, path: &Path) -> bool {
        self.holds(path)
    }
}

pub(crate) fn refused() -> ApiError {
    ApiError::new(StatusCode::FORBIDDEN, "Access to this path is not allowed")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::symlink;

    #[test]
    fn only_what_a_chat_shows_is_left_of_the_own_folders() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().canonicalize().unwrap();
        for folder in [
            "data/logs",
            "data/attachments/c1",
            "data/scratch/c1",
            "data/codex-home/generated_images/t1",
            "data/relay",
            "data/move-uploads/m1",
            "data/move-offers",
            "data/artifact-cache/a1/1",
            "config",
            "project",
        ] {
            fs::create_dir_all(home.join(folder)).unwrap();
        }
        symlink(home.join("data"), home.join("alias")).unwrap();
        let own = OwnFiles::new([home.join("alias"), home.join("config")]);
        for (path, held) in [
            ("data", true),
            ("data/config.json", true),
            ("data/logs/today.log", true),
            ("data/codex-home/auth.json", true),
            ("data/scratch/../config.json", true),
            ("data/relay/device.json", true),
            ("data/move-uploads/m1/files", true),
            ("data/move-offers/o1", true),
            ("data/artifact-cache/a1/1/index.html", true),
            ("config/config.json", true),
            ("data/attachments/c1/a.png", false),
            ("data/scratch/c1/notes.md", false),
            ("data/codex-home/generated_images/t1/a.png", false),
            ("project/config.json", false),
        ] {
            assert_eq!(own.holds(&home.join(path)), held, "{path}");
        }
    }

    #[test]
    fn a_link_in_place_of_a_shown_folder_exempts_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().canonicalize().unwrap();
        symlink(&data, data.join("scratch")).unwrap();
        assert!(OwnFiles::new([data.clone()]).holds(&data.join("config.json")));
    }
}
