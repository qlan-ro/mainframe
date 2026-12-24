//! The macOS half of [`crate::peer`]: who signed the process behind a socket.

use core_foundation::base::TCFType as _;
use core_foundation::data::CFData;
use nix::sys::socket::{getsockopt, sockopt::LocalPeerToken};
use security_framework::os::macos::code_signing::{
    Flags, GuestAttributes, SecCode, SecRequirement,
};
use tokio::net::UnixStream;

use crate::peer::{PeerCheck, PeerError};

/// Mainframe's helper of a release: its bundle ID, signed with our team's
/// Developer ID. The two fields say Developer ID, so a development certificate
/// of the team isn't enough.
const HELPER: &str = "identifier \"ro.qlan.mainframe.computer-helper\" \
    and anchor apple generic \
    and certificate leaf[subject.OU] = \"D33CLM268G\" \
    and certificate 1[field.1.2.840.113635.100.6.2.6] exists \
    and certificate leaf[field.1.2.840.113635.100.6.1.13] exists";

pub(crate) struct SignedHelper;

impl PeerCheck for SignedHelper {
    fn check(&self, stream: &UnixStream) -> Result<(), PeerError> {
        check(stream, HELPER)
    }
}

/// Whether the process that connected, and not one that got its number later,
/// still runs the code it was signed with and fits `requirement`.
fn check(stream: &UnixStream, requirement: &str) -> Result<(), PeerError> {
    let refused = |why| move |_| PeerError::Signature(why);
    let token = getsockopt(stream, LocalPeerToken).map_err(|e| PeerError::Io(e.into()))?;
    let bytes: Vec<u8> = token
        .val
        .iter()
        .flat_map(|part| part.to_ne_bytes())
        .collect();
    let token = CFData::from_buffer(&bytes);
    let mut peer = GuestAttributes::new();
    peer.set_audit_token(token.as_concrete_TypeRef());

    let requirement = requirement
        .parse::<SecRequirement>()
        .map_err(refused("the requirement can't be read"))?;
    let code = SecCode::copy_guest_with_attribues(None, &peer, Flags::NONE)
        .map_err(refused("the process is gone or unknown"))?;
    code.check_validity(Flags::NONE, &requirement)
        .map_err(refused("it isn't Mainframe's helper"))
}

#[cfg(test)]
mod tests {
    use std::process::Stdio;

    use tokio::net::UnixListener;
    use tokio::process::Command;

    use super::*;

    /// A program of Apple's, connected to a socket of this test.
    #[tokio::test]
    async fn a_peer_is_judged_by_its_own_signature() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("s");
        let listener = UnixListener::bind(&socket).unwrap();
        let mut nc = Command::new("/usr/bin/nc")
            .arg("-U")
            .arg(&socket)
            .stdin(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let (stream, _) = listener.accept().await.unwrap();
        check(&stream, "identifier \"com.apple.nc\" and anchor apple").unwrap();
        for other in ["identifier \"com.apple.cat\"", "not a requirement"] {
            let refused = check(&stream, other);
            assert!(matches!(refused, Err(PeerError::Signature(_))), "{other}");
        }
        assert!(matches!(
            SignedHelper.check(&stream),
            Err(PeerError::Signature(_))
        ));

        // Its number may belong to another process by now.
        nc.kill().await.unwrap();
        assert!(check(&stream, "anchor apple").is_err());
    }

    #[tokio::test]
    async fn an_unsigned_helper_is_refused() {
        let (stream, _other) = UnixStream::pair().unwrap();
        let refused = SignedHelper.check(&stream);
        assert!(matches!(refused, Err(PeerError::Signature(_))));
    }
}
