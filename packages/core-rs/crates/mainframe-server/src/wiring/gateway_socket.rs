//! The Unix socket a project workspace's gateway connects to. Another login could take
//! over the daemon's TCP port while it is down, but can't enter this socket's folder.

use std::io::{self, ErrorKind};
use std::os::unix::fs::{FileTypeExt, MetadataExt, PermissionsExt};
use std::path::Path;

use tokio::net::{UnixListener, UnixStream};

fn require_private(folder: &Path) -> io::Result<()> {
    let metadata = std::fs::metadata(folder)?;
    let ours = metadata.uid() == rustix::process::geteuid().as_raw();
    if ours && metadata.mode() & 0o077 == 0 {
        return Ok(());
    }
    Err(io::Error::new(
        ErrorKind::PermissionDenied,
        "the gateway socket's folder must be one only its owner can access",
    ))
}

/// Replaces what a crashed daemon left behind, and nothing else.
async fn clear(path: &Path) -> io::Result<()> {
    let metadata = match std::fs::symlink_metadata(path) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
        found => found?,
    };
    if !metadata.file_type().is_socket() || UnixStream::connect(path).await.is_ok() {
        return Err(io::Error::new(
            ErrorKind::AddrInUse,
            "the gateway socket's path is in use",
        ));
    }
    std::fs::remove_file(path)
}

pub(crate) async fn bind(path: &Path) -> io::Result<UnixListener> {
    let folder = path.parent().filter(|p| !p.as_os_str().is_empty());
    require_private(folder.unwrap_or(Path::new(".")))?;
    clear(path).await?;
    let listener = UnixListener::bind(path)?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    Ok(listener)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(mode: u32) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(mode)).unwrap();
        dir
    }

    #[tokio::test]
    async fn only_a_folder_closed_to_other_logins_may_hold_the_socket() {
        for (mode, usable) in [(0o700, true), (0o750, false), (0o701, false)] {
            let dir = folder(mode);
            let path = dir.path().join("daemon.sock");
            assert_eq!(bind(&path).await.is_ok(), usable, "{mode:o}");
            assert_eq!(path.exists(), usable, "{mode:o}");
        }
    }

    #[tokio::test]
    async fn a_stale_socket_is_replaced_but_never_a_live_one_or_a_file() {
        let dir = folder(0o700);
        let path = dir.path().join("daemon.sock");
        let live = bind(&path).await.unwrap();
        assert_eq!(bind(&path).await.unwrap_err().kind(), ErrorKind::AddrInUse);
        drop(live);
        assert!(path.exists());
        assert!(bind(&path).await.is_ok());

        let file = dir.path().join("notes");
        std::fs::write(&file, "keep").unwrap();
        assert!(bind(&file).await.is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "keep");
    }
}
