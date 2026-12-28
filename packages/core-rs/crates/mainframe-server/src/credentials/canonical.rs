//! The bytes the Mac app signs to approve a request, and their verification.
//! `docs/projects/CREDENTIALS.md` specifies the format; a change here needs a
//! new domain tag.

use aws_lc_rs::signature::{ED25519, UnparsedPublicKey};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_automations::credentials::SecretValue;
use sha2::{Digest as _, Sha256};

use super::{CheckedCredential, CheckedGrant, CredentialFailure, PendingRequest, ValueSource};

const DOMAIN: &str = "mainframe.credential.approval.v4";
const PUBLIC_KEY_BYTES: usize = 32;

fn text(value: Option<&String>) -> String {
    value.cloned().unwrap_or_default()
}

fn value_text(source: ValueSource, value: Option<&SecretValue>) -> String {
    match source {
        ValueSource::None => String::new(),
        ValueSource::Held => "held".to_string(),
        ValueSource::WithApproval => {
            let digest = Sha256::digest(value.map_or("", SecretValue::expose));
            format!("sha256:{}", hex::encode(digest))
        }
    }
}

fn credential_parts(credential: Option<&CheckedCredential>) -> [String; 6] {
    let Some(credential) = credential else {
        return Default::default();
    };
    [
        credential.id.clone(),
        credential.name.clone(),
        text(credential.previous_name.as_ref()),
        credential.purpose.as_str().to_string(),
        credential.hosts.join("\n"),
        credential.access.as_str().to_string(),
    ]
}

fn grant_parts(grant: Option<&CheckedGrant>) -> [String; 9] {
    let Some(grant) = grant else {
        return Default::default();
    };
    let delegated = if grant.delegated { "delegated" } else { "" };
    [
        grant.grantee.kind.as_str().to_string(),
        grant.grantee.id.clone(),
        grant.grantee_name.clone(),
        grant.project_id.clone(),
        grant.project_name.clone(),
        grant.access.as_str().to_string(),
        grant.duration.as_str().to_string(),
        text(grant.chat_id.as_ref()),
        delegated.to_string(),
    ]
}

/// Every field in its fixed place, each as a big-endian `u32` byte length and
/// its UTF-8 bytes. A field that does not apply is empty. `value` is the one
/// sent with the approval.
pub fn approval_bytes(
    request: &PendingRequest,
    value: Option<&SecretValue>,
    every_session: bool,
) -> Vec<u8> {
    let fields = &request.fields;
    let sender = fields.value_from.as_ref();
    let head = [
        DOMAIN.to_string(),
        request.id.clone(),
        request.nonce.clone(),
        request.expires_at.to_string(),
        fields.worker_id.clone(),
        fields.action.as_str().to_string(),
    ];
    let value = [
        value_text(fields.value, value),
        fields
            .storage
            .map_or_else(String::new, |s| s.as_str().to_string()),
        text(sender.map(|s| &s.device_id)),
        text(sender.map(|s| &s.device_name)),
    ];
    let parts = head
        .into_iter()
        .chain(credential_parts(fields.credential.as_ref()))
        .chain(value)
        .chain(grant_parts(fields.grant.as_ref()))
        .chain([text(fields.new_public_key.as_ref())])
        .chain([
            text(fields.grant.as_ref().and_then(|g| g.send.as_ref())),
            if every_session {
                "every_session".into()
            } else {
                String::new()
            },
        ]);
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
