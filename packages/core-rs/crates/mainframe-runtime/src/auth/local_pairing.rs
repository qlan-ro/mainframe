//! The key a `mainframe pair` on the daemon's own host presents to mint a
//! pairing code when loopback callers are not trusted. It is derived from the
//! owner-only auth secret, so only the daemon's login can compute it.

use super::hmac::{sign_sha256, verify_sha256};

pub const LOCAL_PAIRING_HEADER: &str = "x-mainframe-pairing-key";

const PURPOSE: &[u8] = b"mainframe-local-pairing-v1";

pub fn local_pairing_key(secret: &str) -> Option<String> {
    sign_sha256(secret.as_bytes(), PURPOSE).map(hex::encode)
}

pub fn verify_local_pairing_key(secret: &str, key: &str) -> bool {
    hex::decode(key).is_ok_and(|raw| verify_sha256(secret.as_bytes(), PURPOSE, &raw))
}
