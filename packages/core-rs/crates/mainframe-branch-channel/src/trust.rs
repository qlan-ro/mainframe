use crate::{
    Device, Error, Grant, Kind, Peer, Refusal, Side,
    device::{json, name, records, remove, save},
    removal,
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};
use std::path::{Path, PathBuf};

const WAITING: usize = 100;

const KEEP: Duration = Duration::days(7);

/// A device whose stream waits for a person to compare the code.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Unverified {
    #[serde(flatten)]
    pub peer: Peer,
    /// What that person is to this device.
    pub role: Side,
    pub project_id: String,
    /// The shared session. A hand-off has none.
    pub source_id: Option<String>,
    /// The offer in Cloud when a chat is handed over.
    #[serde(default)]
    pub handoff_id: Option<String>,
    /// This device already trusts the key, and the other person still has to compare.
    pub trusted: bool,
    pub code: String,
    pub first_seen_at: DateTime<Utc>,
}

pub(crate) fn trusted(dir: &Path, peer: &Peer) -> Result<PathBuf, Error> {
    Ok(dir.join("trusted").join(name(peer)?))
}

fn waiting(dir: &Path, peer: &Peer) -> Result<PathBuf, Error> {
    Ok(dir.join("unverified").join(name(peer)?))
}

/// Twelve groups of five digits over both ends, in the same order on both screens.
///
/// Cloud may pick a fake key for each side, so it needs a collision, not a preimage. 60 digits
/// hold about 199 bits, which puts that near 2^99 attempts. That matches a Signal safety number.
pub(crate) fn code(a: &Peer, b: &Peer) -> Result<String, Error> {
    let mut ends = [a, b];
    ends.sort();
    let hash = Sha512::digest(json(&("mainframe/relay/code/1", ends))?);
    let groups = hash.as_chunks::<5>().0.iter().map(|chunk| {
        let n = chunk.iter().fold(0_u64, |n, b| (n << 8) | u64::from(*b));
        format!("{:05}", n % 100_000)
    });
    Ok(groups.collect::<Vec<_>>().join(" "))
}

pub(crate) fn contains(dir: &Path, peer: &Peer) -> Result<bool, Error> {
    Ok(trusted(dir, peer)?.try_exists()?)
}

pub(crate) fn pin(dir: &Path, peer: &Peer) -> Result<(), Error> {
    save(&trusted(dir, peer)?, peer)?;
    removal::readmit(dir, peer)?;
    settle(dir, peer)
}

pub(crate) fn forget(dir: &Path, peer: &Peer) -> Result<(), Error> {
    remove(&trusted(dir, peer)?)
}

pub(crate) fn settle(dir: &Path, peer: &Peer) -> Result<(), Error> {
    remove(&waiting(dir, peer)?)
}

fn list(dir: &Path) -> Result<Vec<Unverified>, Error> {
    let mut found: Vec<Unverified> = Vec::new();
    for path in records(&dir.join("unverified"))? {
        let item: Unverified =
            serde_json::from_slice(&std::fs::read(&path)?).map_err(|_| Error::Identity)?;
        if Utc::now() - item.first_seen_at > KEEP {
            remove(&path)?;
        } else {
            found.push(item);
        }
    }
    found.sort_by_key(|item| item.first_seen_at);
    Ok(found)
}

/// Remembers a device to compare. Cloud chooses who appears here, so the oldest give way at the limit.
pub(crate) fn note(dir: &Path, grant: &Grant, side: Side, trusted: bool) -> Result<Refusal, Error> {
    let binding = &grant.binding;
    let (local, peer) = binding.ends(side);
    let known = list(dir)?;
    let seen = known.iter().find(|item| &item.peer == peer);
    if seen.is_none() {
        for old in known.iter().take((known.len() + 1).saturating_sub(WAITING)) {
            settle(dir, &old.peer)?;
        }
    }
    let item = Unverified {
        peer: peer.clone(),
        role: match side {
            Side::Owner => Side::Viewer,
            Side::Viewer => Side::Owner,
        },
        project_id: binding.project_id.clone(),
        source_id: (binding.kind == Kind::Share).then(|| binding.source_id.clone()),
        handoff_id: (binding.kind == Kind::Handoff).then(|| binding.resource_id.clone()),
        trusted,
        code: code(local, peer)?,
        first_seen_at: seen.map_or_else(Utc::now, |item| item.first_seen_at),
    };
    save(&waiting(dir, peer)?, &item)?;
    Ok(Refusal {
        code: item.code,
        peer: item.peer,
    })
}

impl Device {
    pub async fn unverified(&self) -> Result<Vec<Unverified>, Error> {
        self.stored(list).await
    }

    /// Trusts a listed device after the people compared the code. That person's other keys stay trusted.
    pub async fn trust(&self, peer: Peer) -> Result<(), Error> {
        self.stored(move |dir| {
            if !contains(dir, &peer)? && !list(dir)?.iter().any(|item| item.peer == peer) {
                return Err(Error::NotWaiting);
            }
            pin(dir, &peer)
        })
        .await
    }
}
