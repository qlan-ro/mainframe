//! The bearer token the desktop app presents to use voice on a daemon that
//! trusts loopback callers. It is derived from the owner-only auth secret, so
//! a process that only knows the port cannot produce it.

use super::hmac::{sign_sha256, verify_sha256};

const PURPOSE: &[u8] = b"mainframe-local-voice-v1";

pub fn local_voice_token(secret: &str) -> Option<String> {
    sign_sha256(secret.as_bytes(), PURPOSE).map(hex::encode)
}

pub fn verify_local_voice_token(secret: &str, token: &str) -> bool {
    hex::decode(token).is_ok_and(|raw| verify_sha256(secret.as_bytes(), PURPOSE, &raw))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The desktop shell derives the token itself (`app-tauri`, `commands/auth.rs`)
    /// and its test pins the same pair.
    #[test]
    fn the_token_is_the_one_the_desktop_app_sends() {
        let token = "524046cbdeaf368ac9f869795b84005e389899e15bcc5295db211b060feec5a9";
        assert_eq!(local_voice_token("test-secret").as_deref(), Some(token));
        assert!(verify_local_voice_token("test-secret", token));
        assert!(!verify_local_voice_token("other-secret", token));
    }
}
