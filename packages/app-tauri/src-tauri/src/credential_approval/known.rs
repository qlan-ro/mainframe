//! Which worker answered under each entry this Mac paired. A worker that gave
//! another one's id could show that one's request as its own and pass the
//! signature on, so an id belongs to one entry for good. Only a new entry for
//! the same address can take over what a removed one had.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};

use super::failure::Failure;
use super::workers::LOCAL;
use crate::personal_worker::random_hex;

const FILE: &str = "credential-workers.json";

/// Pairing and approving happen on different threads.
static TURN: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Known {
    worker_id: String,
    /// Where it answered. An entry gets a new name each time it is added.
    #[serde(default)]
    address: Option<String>,
    /// Ids it gave before. Such a worker may still obey this Mac's key.
    #[serde(default)]
    retired: BTreeSet<String>,
    #[serde(default)]
    removed: bool,
    /// The person paired it anew, so it may answer with another id once.
    #[serde(default)]
    paired_again: bool,
}

pub type Entries = BTreeMap<String, Known>;

impl Known {
    fn keeps(&self, worker_id: &str, from: Option<&str>) -> bool {
        let handed_on = self.removed && from.is_some() && self.address.as_deref() == from;
        !handed_on && (self.worker_id == worker_id || self.retired.contains(worker_id))
    }
}

pub trait Records: Send + Sync {
    fn load(&self) -> Result<Entries, Failure>;
    fn save(&self, entries: &Entries) -> Result<(), Failure>;
}

pub struct KnownWorkers(Box<dyn Records>);

impl KnownWorkers {
    pub fn new(records: Box<dyn Records>) -> Self {
        Self(records)
    }

    /// The ones kept next to the list of paired workers, `registry`.
    pub fn beside(registry: &Path) -> Self {
        Self::new(Box::new(RecordFile(registry.with_file_name(FILE))))
    }

    fn change(
        &self,
        change: impl FnOnce(&mut Entries) -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        let _turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
        let before = self.0.load()?;
        let mut entries = before.clone();
        change(&mut entries)?;
        if entries == before {
            return Ok(());
        }
        self.0.save(&entries)
    }

    /// Remembers the id the worker at `address` gives, and refuses one that
    /// changed or is another entry's. This Mac's own worker is not paired: its
    /// id counts.
    pub fn confirm(
        &self,
        entry: &str,
        address: Option<&str>,
        worker_id: &str,
    ) -> Result<(), Failure> {
        self.change(|entries| {
            let before = entries.get(entry);
            let changed = before.filter(|known| known.worker_id != worker_id);
            if entry != LOCAL {
                let taken = entries
                    .iter()
                    .any(|(other, known)| other != entry && known.keeps(worker_id, address));
                if taken || changed.is_some_and(|known| !known.paired_again) {
                    return Err(Failure::OtherWorker);
                }
            }
            let mut retired = before
                .map(|known| known.retired.clone())
                .unwrap_or_default();
            retired.extend(changed.map(|known| known.worker_id.clone()));
            retired.remove(worker_id);
            let known = Known {
                worker_id: worker_id.to_string(),
                address: address.map(str::to_string),
                retired,
                removed: false,
                paired_again: false,
            };
            entries.insert(entry.to_string(), known);
            Ok(())
        })
    }

    pub fn paired(&self, entry: &str) -> Result<(), Failure> {
        self.change(|entries| {
            if let Some(known) = entries.get_mut(entry) {
                known.paired_again = true;
            }
            Ok(())
        })
    }

    pub fn removed(&self, entry: &str) -> Result<(), Failure> {
        self.change(|entries| {
            if let Some(known) = entries.get_mut(entry) {
                known.removed = true;
            }
            Ok(())
        })
    }
}

struct RecordFile(PathBuf);

impl RecordFile {
    fn write(&self, json: &[u8]) -> std::io::Result<()> {
        if let Some(folder) = self.0.parent() {
            std::fs::create_dir_all(folder)?;
        }
        let new = self.0.with_extension(format!("{}.tmp", random_hex(6)));
        std::fs::write(&new, json)?;
        std::fs::rename(&new, &self.0).inspect_err(|_| {
            let _ = std::fs::remove_file(&new);
        })
    }
}

fn unusable(error: impl std::fmt::Display) -> Failure {
    tracing::error!(%error, "the record of known workers cannot be used");
    Failure::Records
}

impl Records for RecordFile {
    /// One that cannot be read is an error: starting over would forget which
    /// ids are taken.
    fn load(&self) -> Result<Entries, Failure> {
        match std::fs::read(&self.0) {
            Ok(json) => serde_json::from_slice(&json).map_err(unusable),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Entries::new()),
            Err(error) => Err(unusable(error)),
        }
    }

    fn save(&self, entries: &Entries) -> Result<(), Failure> {
        let json = serde_json::to_vec_pretty(entries).map_err(unusable)?;
        self.write(&json).map_err(unusable)
    }
}

#[cfg(test)]
#[path = "known_tests.rs"]
mod tests;
