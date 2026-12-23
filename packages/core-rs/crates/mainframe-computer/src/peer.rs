//! Whether the process behind the socket is Mainframe's helper.

use std::io;
use std::os::unix::fs::{FileTypeExt as _, MetadataExt as _};
use std::path::Path;
use std::sync::Arc;

use mainframe_runtime::fs::create_private_dir_all;
use tokio::net::UnixStream;

#[derive(Debug, thiserror::Error)]
pub enum PeerError {
    #[error("the helper's socket is not reachable: {0}")]
    Io(#[from] io::Error),
    #[error("the socket's folder must be a real folder that only its owner can open")]
    Folder,
    #[error("the socket belongs to another login")]
    Owner,
    #[error("the helper's code signature is not accepted: {0}")]
    Signature(&'static str),
}

/// The hook for the macOS code signature check, run on every new connection
/// before the daemon sends anything. An implementation has to identify the
/// peer by its audit token (`LOCAL_PEERTOKEN`), because a process ID can be
/// reused between the check and the first message.
pub trait PeerCheck: Send + Sync {
    fn check(&self, stream: &UnixStream) -> Result<(), PeerError>;
}

/// The check of this build: Mainframe's own signed helper, or nobody where
/// there is none.
#[must_use]
pub fn helper_check() -> Arc<dyn PeerCheck> {
    #[cfg(feature = "development-accepts-any-helper")]
    return Arc::new(AcceptAnyHelper);
    #[cfg(all(
        target_os = "macos",
        not(feature = "development-accepts-any-helper")
    ))]
    return Arc::new(crate::signature::SignedHelper);
    #[cfg(not(any(target_os = "macos", feature = "development-accepts-any-helper")))]
    Arc::new(RefuseUnverified)
}

#[cfg(feature = "development-accepts-any-helper")]
struct AcceptAnyHelper;

#[cfg(feature = "development-accepts-any-helper")]
impl PeerCheck for AcceptAnyHelper {
    fn check(&self, _stream: &UnixStream) -> Result<(), PeerError> {
        tracing::warn!("this build accepts any process as the computer helper");
        Ok(())
    }
}

/// Accepts nothing as the helper: any process of this login could otherwise
/// answer in its place.
pub struct RefuseUnverified;

impl PeerCheck for RefuseUnverified {
    fn check(&self, _stream: &UnixStream) -> Result<(), PeerError> {
        Err(PeerError::Signature("it can't be verified here"))
    }
}

/// Creates the socket's folder for the helper when it is missing, and refuses
/// one another login could reach.
fn check_folder(folder: &Path) -> Result<(), PeerError> {
    create_private_dir_all(folder)?;
    let meta = std::fs::symlink_metadata(folder)?;
    let private = meta.is_dir() && meta.uid() == own_uid() && meta.mode() & 0o077 == 0;
    if private {
        Ok(())
    } else {
        Err(PeerError::Folder)
    }
}

fn own_uid() -> u32 {
    rustix::process::geteuid().as_raw()
}

pub(crate) async fn connect(socket: &Path, peer: &dyn PeerCheck) -> Result<UnixStream, PeerError> {
    check_folder(socket.parent().ok_or(PeerError::Folder)?)?;
    if !std::fs::symlink_metadata(socket)?.file_type().is_socket() {
        return Err(PeerError::Owner);
    }
    let stream = UnixStream::connect(socket).await?;
    if stream.peer_cred()?.uid() != own_uid() {
        return Err(PeerError::Owner);
    }
    peer.check(&stream)?;
    Ok(stream)
}

#[cfg(test)]
mod tests {
    use std::fs::{Permissions, set_permissions};
    use std::os::unix::fs::PermissionsExt as _;

    use super::*;

    #[tokio::test]
    async fn an_open_folder_a_link_and_an_unverified_peer_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("computer");
        let socket = folder.join("helper.sock");
        let missing = connect(&socket, &RefuseUnverified).await;
        assert!(matches!(missing, Err(PeerError::Io(_))));
        assert_eq!(folder.metadata().unwrap().mode() & 0o777, 0o700);

        let _listener = tokio::net::UnixListener::bind(&socket).unwrap();
        let unverified = connect(&socket, &RefuseUnverified).await;
        assert!(matches!(unverified, Err(PeerError::Signature(_))));

        let link = dir.path().join("link");
        std::os::unix::fs::symlink(&folder, &link).unwrap();
        let linked = connect(&link.join("helper.sock"), &RefuseUnverified).await;
        assert!(matches!(linked, Err(PeerError::Folder)));

        set_permissions(&folder, Permissions::from_mode(0o755)).unwrap();
        let open = connect(&socket, &RefuseUnverified).await;
        assert!(matches!(open, Err(PeerError::Folder)));
    }
}
