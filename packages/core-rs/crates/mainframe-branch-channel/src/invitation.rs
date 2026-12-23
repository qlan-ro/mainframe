//! Proofs of who sent and who accepted an invitation.
//!
//! The link carries a 256-bit secret that Cloud never receives. Each side authenticates its own user,
//! membership and key with HMAC-SHA256 under a role key derived from that secret with HKDF-SHA256.
use crate::{
    Device, Error, Peer, PeerIds,
    device::{decode, json, name, records, remove, save},
    trust,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use hkdf::Hkdf;
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::path::{Path, PathBuf};
use zeroize::Zeroizing;

/// An invitee may open the first stream long after joining. Later than this they compare the code.
const KEEP_SECONDS: i64 = 30 * 24 * 60 * 60;

#[derive(Serialize, Deserialize)]
struct Pending {
    secret: String,
    project: String,
    inviter: Peer,
    created: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Invited {
    pub public_key: String,
    pub secret: String,
    pub proof: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Invitation {
    pub project_id: String,
    pub secret: String,
    pub proof: String,
    pub inviter: Peer,
    pub invitee: PeerIds,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub public_key: String,
    pub proof: String,
}

fn mac(secret: &str, role: &str, claim: &impl Serialize) -> Result<Hmac<Sha256>, Error> {
    let secret = Zeroizing::new(decode(secret)?);
    let mut key = Zeroizing::new([0; 32]);
    Hkdf::<Sha256>::new(Some(b"mainframe/invitation/1"), secret.as_slice())
        .expand(role.as_bytes(), key.as_mut_slice())
        .map_err(|_| Error::Identity)?;
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_slice()).map_err(|_| Error::Identity)?;
    mac.update(&json(claim)?);
    Ok(mac)
}

fn from_inviter(secret: &str, project: &str, inviter: &Peer) -> Result<Hmac<Sha256>, Error> {
    mac(secret, "inviter", &(project, inviter))
}

fn from_invitee(
    secret: &str,
    project: &str,
    inviter: &Peer,
    invitee: &Peer,
) -> Result<Hmac<Sha256>, Error> {
    mac(secret, "invitee", &(project, inviter, invitee))
}

fn encode(mac: Hmac<Sha256>) -> String {
    B64.encode(mac.finalize().into_bytes())
}

fn matches(mac: Hmac<Sha256>, proof: &str) -> bool {
    decode(proof).is_ok_and(|proof| mac.verify_slice(&proof).is_ok())
}

fn path(dir: &Path, proof: &str) -> Result<PathBuf, Error> {
    Ok(dir.join("invitations").join(name(&proof)?))
}

/// Trusts `peer` if one of this device's open invitations proves it. Each invitation proves one device.
pub(crate) fn redeem(dir: &Path, project: &str, peer: &Peer, proof: &str) -> Result<bool, Error> {
    for path in records(&dir.join("invitations"))? {
        let pending: Pending =
            serde_json::from_slice(&std::fs::read(&path)?).map_err(|_| Error::Identity)?;
        if chrono::Utc::now().timestamp() - pending.created > KEEP_SECONDS {
            remove(&path)?;
            continue;
        }
        let expected = from_invitee(&pending.secret, project, &pending.inviter, peer)?;
        if pending.project == project && matches(expected, proof) {
            trust::pin(dir, peer)?;
            remove(&path)?;
            return Ok(true);
        }
    }
    Ok(false)
}

impl Device {
    fn end(&self, ids: PeerIds) -> Result<Peer, Error> {
        if ids.user_id.is_empty() || ids.membership_id.is_empty() {
            return Err(Error::Identity);
        }
        Ok(Peer {
            user_id: ids.user_id,
            membership_id: ids.membership_id,
            public_key: self.public_key(),
        })
    }

    pub async fn invite(&self, project: String, inviter: PeerIds) -> Result<Invited, Error> {
        let inviter = self.end(inviter)?;
        let secret = B64.encode(rand::random::<[u8; 32]>());
        let proof = encode(from_inviter(&secret, &project, &inviter)?);
        let invited = Invited {
            public_key: self.public_key(),
            secret: secret.clone(),
            proof: proof.clone(),
        };
        let pending = Pending {
            secret,
            project,
            inviter,
            created: chrono::Utc::now().timestamp(),
        };
        self.stored(move |dir| save(&path(dir, &proof)?, &pending))
            .await?;
        Ok(invited)
    }

    /// Trusts the inviter named by a genuine link and answers with this device's own proof.
    pub async fn accept(&self, invitation: Invitation) -> Result<Reply, Error> {
        let Invitation {
            project_id: project,
            secret,
            proof,
            inviter,
            invitee,
        } = invitation;
        let expected = from_inviter(&secret, &project, &inviter);
        if !expected.is_ok_and(|mac| matches(mac, &proof)) {
            return Err(Error::Invitation);
        }
        let invitee = self.end(invitee)?;
        let proof = encode(from_invitee(&secret, &project, &inviter, &invitee)?);
        self.stored(move |dir| trust::pin(dir, &inviter)).await?;
        Ok(Reply {
            public_key: self.public_key(),
            proof,
        })
    }

    /// Makes a withdrawn link worthless on this device, whatever Cloud says about it later.
    pub async fn forget(&self, proof: String) -> Result<(), Error> {
        self.stored(move |dir| remove(&path(dir, &proof)?)).await
    }
}

#[cfg(test)]
#[path = "invitation_tests.rs"]
mod tests;
