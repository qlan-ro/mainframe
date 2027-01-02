//! One daemon at a time works in a data folder. A second one would take the first one's
//! servers and sessions for leftovers of a crash, and stop them.

use std::fs::{File, OpenOptions, TryLockError};
use std::io::{Read as _, Write as _};
use std::path::Path;

use mainframe_runtime::config::BootPaths;

use super::BootError;

/// The desktop shell reads it to say who is in the way.
const LOCK_FILE: &str = "daemon.lock";

/// The system drops the lock with the file, however the daemon ends.
pub(super) struct DataFolder(#[expect(dead_code, reason = "held for its lock")] Vec<File>);

/// Claims the data folder, and until it has a database also the folder one can move from.
/// `holder` is what a second daemon calls this one.
pub(super) fn claim(paths: &BootPaths, holder: &str) -> Result<DataFolder, BootError> {
    let mut locks = Vec::from_iter(claim_dir(&paths.data_dir, holder)?);
    let [data, config] = [&paths.data_dir, &paths.config_dir].map(|dir| dir.canonicalize().ok());
    if !paths.db_path.exists() && data != config {
        locks.extend(claim_dir(&paths.config_dir, holder)?);
    }
    Ok(DataFolder(locks))
}

fn claim_dir(dir: &Path, holder: &str) -> Result<Option<File>, BootError> {
    match lock(dir, holder) {
        Ok(file) => Ok(Some(file)),
        Err(LockError::Held(holder)) => Err(BootError::DataFolderInUse {
            holder,
            folder: dir.to_owned(),
        }),
        // Some network drives know no locks.
        Err(LockError::Io(error)) => {
            tracing::warn!(%error, dir = %dir.display(), "the data folder could not be locked");
            Ok(None)
        }
    }
}

enum LockError {
    Held(String),
    Io(std::io::Error),
}

impl From<std::io::Error> for LockError {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error)
    }
}

fn lock(dir: &Path, holder: &str) -> Result<File, LockError> {
    std::fs::create_dir_all(dir)?;
    let mut file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join(LOCK_FILE))?;
    match file.try_lock() {
        Ok(()) => {
            let named = file
                .set_len(0)
                .and_then(|()| file.write_all(holder.as_bytes()));
            if let Err(error) = named {
                tracing::warn!(%error, "the lock of the data folder has no name in it");
            }
            Ok(file)
        }
        Err(TryLockError::WouldBlock) => {
            let mut holder = String::new();
            // Windows keeps others from reading a locked file.
            let named = file.read_to_string(&mut holder).is_ok() && !holder.is_empty();
            let unnamed = || "Another copy of Mainframe".to_owned();
            Err(LockError::Held(if named { holder } else { unnamed() }))
        }
        Err(TryLockError::Error(error)) => Err(error.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_in_use_is_refused_by_name_until_its_holder_ends() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("new");
        let first = claim_dir(&dir, "The Mainframe app").unwrap();

        let refused = claim_dir(&dir, "mainframe-daemon")
            .err()
            .unwrap()
            .to_string();
        let folder = dir.display();
        let expected = format!(
            "The Mainframe app already works in the data folder {folder}. Quit it first, or set MAINFRAME_DATA_DIR to another folder."
        );
        assert_eq!(refused, expected);

        drop(first);
        let second = claim_dir(&dir, "mainframe-daemon").unwrap();
        let refused = claim_dir(&dir, "third").err().unwrap().to_string();
        assert!(refused.starts_with("mainframe-daemon already"), "{refused}");
        drop(second);
    }
}
