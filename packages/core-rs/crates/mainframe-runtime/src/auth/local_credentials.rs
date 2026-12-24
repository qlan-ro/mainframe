//! The bearer token the Mac app presents to register its signing key with a
//! daemon that trusts loopback callers. The app derives it from the owner-only
//! auth secret; `docs/projects/CREDENTIALS.md` has a test vector.

use super::hmac::{sign_sha256, verify_sha256};

const PURPOSE: &[u8] = b"mainframe-local-credential-key-v1";

pub fn local_credential_token(secret: &str) -> Option<String> {
    sign_sha256(secret.as_bytes(), PURPOSE).map(hex::encode)
}

pub fn verify_local_credential_token(secret: &str, token: &str) -> bool {
    hex::decode(token).is_ok_and(|raw| verify_sha256(secret.as_bytes(), PURPOSE, &raw))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::local_voice::local_voice_token;

    #[test]
    fn the_token_is_the_documented_one_and_differs_from_the_voice_token() {
        let secret = "example-auth-secret-of-at-least-32-chars";
        let token = local_credential_token(secret).unwrap();
        let doc = include_str!("../../../../../../docs/projects/CREDENTIALS.md");
        assert!(doc.contains(&token), "token {token}");
        assert!(verify_local_credential_token(secret, &token));
        assert!(!verify_local_credential_token("another secret", &token));
        let voice = local_voice_token(secret).unwrap();
        assert!(!verify_local_credential_token(secret, &voice));
    }
}
