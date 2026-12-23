//! Taking trust back from a device: it leaves the list and every open stream to it ends.
use crate::{
    Device, Error, Peer,
    device::{name, records, remove, save},
    trust,
};
use chrono::{DateTime, Utc};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::LazyLock,
};
use tokio::sync::watch;

/// Streams live in this process, so a removal only has to reach the ones here.
static REMOVALS: LazyLock<watch::Sender<u64>> = LazyLock::new(|| watch::Sender::new(0));

/// A device that can open a stream without being confirmed again.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Trusted {
    #[serde(flatten)]
    pub peer: Peer,
    pub trusted_at: DateTime<Utc>,
}

fn marker(dir: &Path, peer: &Peer) -> Result<PathBuf, Error> {
    Ok(dir.join("removed").join(name(peer)?))
}

/// True for a device a person removed. An old invitation can't bring it back.
pub(crate) fn is_removed(dir: &Path, peer: &Peer) -> Result<bool, Error> {
    Ok(marker(dir, peer)?.try_exists()?)
}

pub(crate) fn readmit(dir: &Path, peer: &Peer) -> Result<(), Error> {
    remove(&marker(dir, peer)?)
}

fn list(dir: &Path) -> Result<Vec<Trusted>, Error> {
    let mut found = Vec::new();
    for path in records(&dir.join("trusted"))? {
        let peer = serde_json::from_slice(&std::fs::read(&path)?).map_err(|_| Error::Identity)?;
        let trusted_at = std::fs::metadata(&path)?.modified()?.into();
        found.push(Trusted { peer, trusted_at });
    }
    found.sort_by(|a, b| (a.trusted_at, &a.peer).cmp(&(b.trusted_at, &b.peer)));
    Ok(found)
}

impl Device {
    pub async fn trusted(&self) -> Result<Vec<Trusted>, Error> {
        self.stored(list).await
    }

    /// Ends every stream to `peer`. Returns false when the device wasn't trusted.
    pub async fn distrust(&self, peer: Peer) -> Result<bool, Error> {
        let removed = self
            .stored(move |dir| {
                if !trust::contains(dir, &peer)? {
                    return Ok(false);
                }
                save(&marker(dir, &peer)?, &peer)?;
                trust::forget(dir, &peer)?;
                Ok(true)
            })
            .await?;
        REMOVALS.send_modify(|count| *count += 1);
        Ok(removed)
    }

    /// Start this before the trust check, so no removal falls between the two.
    pub(crate) fn watch(&self, peer: &Peer) -> Result<Watch, Error> {
        Ok(Watch {
            removals: REMOVALS.subscribe(),
            record: trust::trusted(self.dir(), peer)?,
        })
    }
}

/// Follows one device's trust for as long as a stream to it is open.
pub(crate) struct Watch {
    removals: watch::Receiver<u64>,
    record: PathBuf,
}

impl Watch {
    async fn ended(&mut self) {
        while self.removals.changed().await.is_ok() {
            // Checked without yielding, or a send racing it would still go out.
            if !matches!(self.record.try_exists(), Ok(true)) {
                // Later calls must see the removal too.
                self.removals.mark_changed();
                return;
            }
        }
    }

    /// Runs `io` unless the device loses its trust first.
    pub(crate) async fn guard<T>(
        &mut self,
        io: impl Future<Output = Result<T, Error>>,
    ) -> Result<T, Error> {
        tokio::select! {
            biased;
            () = self.ended() => Err(Error::Closed),
            done = io => done,
        }
    }
}
