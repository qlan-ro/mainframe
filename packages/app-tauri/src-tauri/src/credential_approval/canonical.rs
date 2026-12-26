//! The bytes an approval signs. `docs/projects/CREDENTIALS.md` specifies them
//! and the daemon rebuilds them in `mainframe-server/src/credentials/canonical.rs`.

use sha2::{Digest, Sha256};

use super::secret::Secret;
use super::wire::{Credential, Grant, Request, ValueSource};

const DOMAIN: &str = "mainframe.credential.approval.v4";

fn value_text(source: ValueSource, value: Option<&Secret>) -> String {
    match source {
        ValueSource::None => String::new(),
        ValueSource::Held => source.as_str().into(),
        ValueSource::WithApproval => {
            let digest = Sha256::digest(value.map_or("", Secret::expose));
            format!("sha256:{}", hex::encode(digest))
        }
    }
}

fn text(value: Option<&String>) -> String {
    value.cloned().unwrap_or_default()
}

fn credential_parts(credential: Option<&Credential>) -> [String; 6] {
    let Some(credential) = credential else {
        return Default::default();
    };
    [
        credential.id.clone(),
        credential.name.clone(),
        text(credential.previous_name.as_ref()),
        credential.purpose.as_str().into(),
        credential.hosts.join("\n"),
        credential.access.as_str().into(),
    ]
}

fn grant_parts(grant: Option<&Grant>) -> [String; 9] {
    let Some(grant) = grant else {
        return Default::default();
    };
    [
        grant.grantee.kind.as_str().into(),
        grant.grantee.id.clone(),
        grant.grantee_name.clone(),
        grant.project_id.clone(),
        grant.project_name.clone(),
        grant.access.as_str().into(),
        grant.duration.as_str().into(),
        text(grant.chat_id.as_ref()),
        if grant.delegated { "delegated" } else { "" }.into(),
    ]
}

/// `value` is the one entered in the window, for a request that asks for it.
pub fn approval_bytes(request: &Request, value: Option<&Secret>, every_session: bool) -> Vec<u8> {
    let sender = request.value_from.as_ref();
    let head = [
        DOMAIN.to_string(),
        request.id.clone(),
        request.nonce.clone(),
        request.expires_at.to_string(),
        request.worker_id.clone(),
        request.action.as_str().into(),
    ];
    let stored = [
        value_text(request.value, value),
        request.storage.map_or("", |s| s.as_str()).into(),
        text(sender.map(|s| &s.device_id)),
        text(sender.map(|s| &s.device_name)),
    ];
    let mut bytes = Vec::new();
    for part in head
        .into_iter()
        .chain(credential_parts(request.credential.as_ref()))
        .chain(stored)
        .chain(grant_parts(request.grant.as_ref()))
        .chain([text(request.new_public_key.as_ref())])
        .chain([
            text(request.grant.as_ref().and_then(|g| g.send.as_ref())),
            if every_session {
                "every_session".into()
            } else {
                String::new()
            },
        ])
    {
        // An answer of the daemon is capped far below 4 GiB.
        let length = u32::try_from(part.len()).unwrap_or(u32::MAX);
        bytes.extend_from_slice(&length.to_be_bytes());
        bytes.extend_from_slice(part.as_bytes());
    }
    bytes
}
