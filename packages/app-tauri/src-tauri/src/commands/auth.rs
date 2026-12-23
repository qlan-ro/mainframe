//! Tokens for this Mac's own daemon, derived from its auth secret. Only native
//! code computes them, and no command returns the secret itself.

use std::path::PathBuf;

use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;
use zeroize::Zeroizing;

/// Must equal `PURPOSE` in `mainframe-runtime/src/auth/local_credentials.rs`.
const LOCAL_CREDENTIAL_PURPOSE: &[u8] = b"mainframe-local-credential-key-v1";

/// The token that lets this app register its signing key with the local daemon.
pub fn local_credential_token() -> Option<Zeroizing<String>> {
    auth_secret()
        .as_deref()
        .and_then(|secret| local_token(secret, LOCAL_CREDENTIAL_PURPOSE))
        .map(Zeroizing::new)
}

/// The daemon prefers `AUTH_TOKEN_SECRET`, and it inherits this process's environment.
fn auth_secret() -> Option<String> {
    let usable = |secret: &String| !secret.is_empty();
    std::env::var("AUTH_TOKEN_SECRET")
        .ok()
        .filter(usable)
        .or_else(|| read_auth_secret(&data_dir().join("config.json")).filter(usable))
}

fn local_token(secret: &str, purpose: &[u8]) -> Option<String> {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(purpose);
    Some(hex::encode(mac.finalize().into_bytes()))
}

/// Where the local daemon keeps its files.
pub fn data_dir() -> PathBuf {
    std::env::var_os("MAINFRAME_DATA_DIR").map_or_else(
        || {
            dirs::home_dir()
                .unwrap_or_else(|| PathBuf::from("/tmp"))
                .join(".mainframe")
        },
        PathBuf::from,
    )
}

fn read_auth_secret(config_path: &PathBuf) -> Option<String> {
    let content = std::fs::read_to_string(config_path)
        .map_err(|e| {
            tracing::debug!(path = %config_path.display(), err = %e, "config.json not readable");
        })
        .ok()?;

    let value: serde_json::Value = serde_json::from_str(&content)
        .map_err(|_| {
            tracing::warn!(path = %config_path.display(), "config.json parse failed");
        })
        .ok()?;

    value
        .get("authSecret")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_credential_token_is_the_documented_one() {
        let secret = "example-auth-secret-of-at-least-32-chars";
        let token = local_token(secret, LOCAL_CREDENTIAL_PURPOSE).unwrap();
        assert_eq!(
            token,
            "4d22c1a447511b0bdb6451cb255b7e93962b92a89344c5e4769f5988ba4c467f"
        );
    }
}
