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
