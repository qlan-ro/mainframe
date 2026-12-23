//! The bytes the Mac app signs to approve a request, and their verification.
//! `docs/projects/CREDENTIALS.md` specifies the format; a change here needs a
//! new domain tag.

use aws_lc_rs::signature::{ED25519, UnparsedPublicKey};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_automations::credentials::SecretValue;
use sha2::{Digest as _, Sha256};

use super::{CredentialFailure, PendingRequest, ValueSource};

const DOMAIN: &str = "mainframe.credential.approval.v3";
const PUBLIC_KEY_BYTES: usize = 32;

/// Every field in its fixed place, each as a big-endian `u32` byte length and
/// its UTF-8 bytes. A field that does not apply is empty. `value` is the one
/// sent with the approval.
pub fn approval_bytes(request: &PendingRequest, value: Option<&SecretValue>) -> Vec<u8> {
    let fields = &request.fields;
    let credential = fields.credential.as_ref();
    let grant = fields.grant.as_ref();
    let sender = fields.value_from.as_ref();
    let delegated = match grant {
        Some(grant) if grant.delegated => "delegated",
        _ => "",
    };
    let text = |value: Option<&String>| value.cloned().unwrap_or_default();
    let value = match (fields.value, value) {
        (ValueSource::None, _) => String::new(),
        (ValueSource::Held, _) => "held".to_string(),
        (ValueSource::WithApproval, value) => {
            let digest = Sha256::digest(value.map_or("", SecretValue::expose));
            format!("sha256:{}", hex::encode(digest))
        }
    };
    let parts = [
        DOMAIN.to_string(),
        request.id.clone(),
        request.nonce.clone(),
        request.expires_at.to_string(),
        fields.worker_id.clone(),
        fields.action.as_str().to_string(),
        text(credential.map(|c| &c.id)),
        text(credential.map(|c| &c.name)),
        text(credential.and_then(|c| c.previous_name.as_ref())),
        credential.map_or_else(String::new, |c| c.purpose.as_str().to_string()),
        credential.map_or_else(String::new, |c| c.hosts.join("\n")),
        credential.map_or_else(String::new, |c| c.access.as_str().to_string()),
        value,
        fields
            .storage
            .map_or_else(String::new, |s| s.as_str().to_string()),
        text(sender.map(|s| &s.device_id)),
        text(sender.map(|s| &s.device_name)),
        grant.map_or_else(String::new, |g| g.grantee.kind.as_str().to_string()),
        text(grant.map(|g| &g.grantee.id)),
        text(grant.map(|g| &g.grantee_name)),
        text(grant.map(|g| &g.project_id)),
        text(grant.map(|g| &g.project_name)),
        grant.map_or_else(String::new, |g| g.access.as_str().to_string()),
        grant.map_or_else(String::new, |g| g.duration.as_str().to_string()),
        text(grant.and_then(|g| g.chat_id.as_ref())),
        delegated.to_string(),
        text(fields.new_public_key.as_ref()),
    ];
    let mut bytes = Vec::new();
    for part in parts {
        // Fields are far below 4 GiB: every one is bounded where it enters.
        let length = u32::try_from(part.len()).unwrap_or(u32::MAX);
        bytes.extend_from_slice(&length.to_be_bytes());
        bytes.extend_from_slice(part.as_bytes());
    }
    bytes
}

fn key_bytes(public_key: &str) -> Result<Vec<u8>, CredentialFailure> {
    STANDARD
        .decode(public_key)
        .ok()
        .filter(|bytes| bytes.len() == PUBLIC_KEY_BYTES)
        .ok_or(CredentialFailure::InvalidKey)
}

/// The key in the one base64 spelling that is stored and compared.
pub(super) fn public_key(raw: &str) -> Result<String, CredentialFailure> {
    key_bytes(raw.trim()).map(|bytes| STANDARD.encode(bytes))
}

pub(super) fn key_id(public_key: &str) -> Result<String, CredentialFailure> {
    let digest = Sha256::digest(key_bytes(public_key)?);
    Ok(hex::encode(digest))
}

pub(super) fn verify(
    public_key: &str,
    message: &[u8],
    signature: &str,
) -> Result<(), CredentialFailure> {
    let signature = STANDARD
        .decode(signature)
        .map_err(|_| CredentialFailure::SignatureInvalid)?;
    UnparsedPublicKey::new(&ED25519, key_bytes(public_key)?)
        .verify(message, &signature)
        .map_err(|_| CredentialFailure::SignatureInvalid)
}
