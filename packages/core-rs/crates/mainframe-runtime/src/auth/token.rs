//! WIRE-CRITICAL: a device token minted by an earlier daemon release must keep
//! validating. A token is `"<payload>.<signature>"`: `payload` is the unpadded
//! base64url of the JSON `{"deviceId","iat","epoch"?,"unproven"?}` in that order, and
//! `signature` is the unpadded base64url of HMAC-SHA256(secret, `payload` as
//! text).

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rand::RngExt;
use serde::{Deserialize, Serialize};

use super::hmac::{sign_sha256, verify_sha256};

/// The signed token payload. Field order (deviceId, iat, epoch, unproven) is fixed so
/// `serde_json` reproduces the exact bytes that get signed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenPayload {
    pub device_id: String,
    pub iat: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub epoch: Option<i64>,
    /// Any program on this computer could have asked for the pairing code. Absent when the
    /// owner's app, `mainframe pair` or a trusted device did, and in every older token.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub unproven: bool,
}

impl TokenPayload {
    #[must_use]
    pub fn new(device_id: &str, epoch: Option<i64>) -> Self {
        Self {
            device_id: device_id.to_string(),
            iat: mainframe_types::time::now_ms(),
            epoch,
            unproven: false,
        }
    }

    /// The device's `auth_epoch` this token was minted for. One without an epoch only matches `-1`.
    #[must_use]
    pub fn pairing_epoch(&self) -> i64 {
        self.epoch.unwrap_or(-1)
    }
}

/// Mints a device token for `device_id`, stamped with the current time in ms.
pub fn generate_token(secret: &str, device_id: &str, epoch: Option<i64>) -> String {
    sign_payload(secret, &TokenPayload::new(device_id, epoch))
}

pub fn sign_payload(secret: &str, payload: &TokenPayload) -> String {
    // Serialization of a plain struct cannot fail.
    let payload_json = serde_json::to_string(payload).unwrap_or_default();
    let payload_b64 = URL_SAFE_NO_PAD.encode(payload_json);
    let sig = sign(secret, payload_b64.as_bytes());
    format!("{payload_b64}.{sig}")
}

/// The verified payload of `token`, or `None` for anything else. `hmac`
/// compares in constant time, and the base64 engine rejects a signature with
/// non-canonical trailing bits, so each signature has exactly one spelling.
pub(crate) fn validate_token(secret: &str, token: &str) -> Option<TokenPayload> {
    let (payload_b64, sig) = token.split_once('.')?;
    let sig = URL_SAFE_NO_PAD.decode(sig).ok()?;
    if !verify_sha256(secret.as_bytes(), payload_b64.as_bytes(), &sig) {
        return None;
    }
    let decoded = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
    serde_json::from_slice(&decoded).ok()
}

/// A 6-char pairing code over `[A-Z0-9]`.
pub fn generate_pairing_code() -> String {
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let mut rng = rand::rng();
    (0..6)
        .map(|_| CHARS[rng.random_range(0..CHARS.len())] as char)
        .collect()
}

/// base64url(HMAC-SHA256(secret, data)).
fn sign(secret: &str, data: &[u8]) -> String {
    sign_sha256(secret.as_bytes(), data)
        .map(|signature| URL_SAFE_NO_PAD.encode(signature))
        .unwrap_or_default()
}

#[cfg(test)]
#[path = "token_tests.rs"]
mod tests;
