//! The bearer token the desktop app presents to install a provider CLI or sign
//! in to it. It is derived from the owner-only auth secret, so a process that
//! only knows the port cannot produce it.

use super::hmac::{sign_sha256, verify_sha256};

const PURPOSE: &[u8] = b"mainframe-local-provider-setup-v1";

pub fn local_provider_setup_token(secret: &str) -> Option<String> {
    sign_sha256(secret.as_bytes(), PURPOSE).map(hex::encode)
}

pub fn verify_local_provider_setup_token(secret: &str, token: &str) -> bool {
    hex::decode(token).is_ok_and(|raw| verify_sha256(secret.as_bytes(), PURPOSE, &raw))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The desktop shell derives the token itself (`app-tauri`, `commands/auth.rs`)
    /// and its test pins the same pair.
    #[test]
    fn the_token_is_the_one_the_desktop_app_sends() {
        let token = "380c9dee4826dfe3942aabbb0a74d88bf8820db7683b4a30ec1198933345bc9a";
        assert_eq!(
            local_provider_setup_token("test-secret").as_deref(),
            Some(token)
        );
        assert!(verify_local_provider_setup_token("test-secret", token));
        assert!(!verify_local_provider_setup_token("other-secret", token));
    }
}
