//! Proves to a project worker's daemon that a loopback caller is its gateway.

use std::path::Path;

use super::hmac::{sign_sha256, verify_sha256};
use crate::fs::read_owner_only;

pub const GATEWAY_KEY_HEADER: &str = "x-mainframe-gateway-key";
pub const GATEWAY_KEY_FILE_ENV: &str = "MAINFRAME_GATEWAY_KEY_FILE";
/// The Unix socket where the daemon answers its gateway.
pub const GATEWAY_SOCKET_ENV: &str = "MAINFRAME_GATEWAY_SOCKET";

const PURPOSE: &[u8] = b"mainframe-gateway-key-v1";
const HEX_LEN: usize = 64;

#[derive(Debug, thiserror::Error)]
pub enum GatewayKeyError {
    #[error("the gateway key file cannot be used: {0}")]
    Unreadable(#[from] std::io::Error),
    #[error("the gateway key file must hold 64 lowercase hex characters")]
    Malformed,
}

#[derive(Clone)]
pub struct GatewayKey(String);

impl std::fmt::Debug for GatewayKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("GatewayKey(<redacted>)")
    }
}

impl GatewayKey {
    pub fn load(path: &Path) -> Result<Self, GatewayKeyError> {
        Self::parse(&read_owner_only(path, HEX_LEN + 1)?)
    }

    pub fn parse(text: &str) -> Result<Self, GatewayKeyError> {
        let key = text.trim_end_matches('\n');
        let hex = |b: u8| b.is_ascii_digit() || (b'a'..=b'f').contains(&b);
        if key.len() == HEX_LEN && key.bytes().all(hex) {
            Ok(Self(key.to_owned()))
        } else {
            Err(GatewayKeyError::Malformed)
        }
    }

    /// The header value the gateway sends. Mark it sensitive.
    pub fn expose(&self) -> &str {
        &self.0
    }

    /// Compares keyed digests, so timing reveals neither content nor length.
    pub fn matches(&self, presented: &[u8]) -> bool {
        sign_sha256(presented, PURPOSE)
            .is_some_and(|mac| verify_sha256(self.0.as_bytes(), PURPOSE, &mac))
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn only_the_exact_key_matches_and_debug_hides_it() {
        let key = GatewayKey::parse(&format!("{KEY}\n")).unwrap();
        assert!(key.matches(KEY.as_bytes()));
        for wrong in ["", &KEY[1..], &KEY.to_uppercase(), &"0".repeat(64)] {
            assert!(!key.matches(wrong.as_bytes()), "{wrong}");
        }
        assert!(!key.matches(format!("{KEY}0").as_bytes()));
        assert!(!format!("{key:?}").contains(KEY));
    }

    #[test]
    fn a_key_file_others_can_read_or_that_is_not_a_key_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gateway.key");
        assert!(GatewayKey::load(&path).is_err());
        let write = |text: &str, mode| {
            std::fs::write(&path, text).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
            GatewayKey::load(&path)
        };
        assert!(write(KEY, 0o600).is_ok());
        for mode in [0o640, 0o604, 0o666, 0o610] {
            assert!(write(KEY, mode).is_err(), "{mode:o}");
        }
        for text in ["", "short", &KEY.to_uppercase(), &format!("{KEY}{KEY}")] {
            assert!(write(text, 0o600).is_err(), "{text}");
        }
        write(KEY, 0o600).unwrap();
        let link = dir.path().join("link");
        std::os::unix::fs::symlink(&path, &link).unwrap();
        assert!(GatewayKey::load(&link).is_err());
    }
}
