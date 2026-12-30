//! Non-secret worker settings in `personal-workers.json`, beside the remote
//! daemon registry. Device tokens stay with the client's keyring wiring and
//! pairing codes are never written.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::error::WorkerError;
use super::site::{Site, Workspace};
use super::target::SshTarget;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerRecord {
    pub id: String,
    pub target: String,
    pub label: String,
    pub version: Option<String>,
    pub remote_port: u16,
    pub local_port: Option<u16>,
    /// The Cloud address a personal worker is started with.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloud_url: Option<String>,
    /// Present on a project worker; absent on the person's own worker.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project: Option<ProjectWorker>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectWorker {
    pub gateway_port: u16,
    /// Known once Cloud has registered the worker.
    pub workspace: Option<Workspace>,
}

impl WorkerRecord {
    pub fn site(&self) -> Result<Site, WorkerError> {
        Ok(Site {
            target: SshTarget::parse(&self.target)?,
            project_worker: self.project.as_ref().map(|_| self.id.clone()),
        })
    }
}

pub struct Store {
    path: PathBuf,
}

impl Store {
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }

    /// A missing file is empty. An unreadable one is an error, so a save
    /// never replaces settings it could not read.
    pub fn load(&self) -> Result<Vec<WorkerRecord>, WorkerError> {
        match std::fs::read(&self.path) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| WorkerError::Storage),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(_) => Err(WorkerError::Storage),
        }
    }

    pub fn get(&self, id: &str) -> Result<WorkerRecord, WorkerError> {
        self.load()?
            .into_iter()
            .find(|record| record.id == id)
            .ok_or(WorkerError::UnknownWorker)
    }

    /// The person's own worker at this login. Project workers are found by ID.
    pub fn find_personal(&self, target: &str) -> Result<Option<WorkerRecord>, WorkerError> {
        Ok(self
            .load()?
            .into_iter()
            .find(|record| record.project.is_none() && record.target == target))
    }

    pub fn find_project(&self, id: &str) -> Result<Option<WorkerRecord>, WorkerError> {
        Ok(self
            .load()?
            .into_iter()
            .find(|record| record.project.is_some() && record.id == id))
    }

    pub fn upsert(&self, record: &WorkerRecord) -> Result<(), WorkerError> {
        let mut records = self.load()?;
        match records.iter_mut().find(|existing| existing.id == record.id) {
            Some(existing) => *existing = record.clone(),
            None => records.push(record.clone()),
        }
        self.write(&records)
    }

    fn write(&self, records: &[WorkerRecord]) -> Result<(), WorkerError> {
        let json = serde_json::to_vec_pretty(records).map_err(|_| WorkerError::Storage)?;
        replace_file(&self.path, &json).map_err(|_| WorkerError::Storage)
    }
}

/// Swaps in a whole new file, so a save that fails leaves the old one as it was.
pub fn replace_file(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let temp = path.with_extension(format!("{}.tmp", random_hex(6)));
    write_owner_only(&temp, bytes)
        .and_then(|()| std::fs::rename(&temp, path))
        .inspect_err(|_| {
            let _ = std::fs::remove_file(&temp);
        })
}

fn write_owner_only(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

/// Hex of `bytes` random bytes from the OS. Falls back to time and pid only if
/// `/dev/urandom` is unreadable; these values name files and pick ports, they
/// are not secrets.
pub fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    let read = std::fs::File::open("/dev/urandom").and_then(|mut file| file.read_exact(&mut buf));
    if read.is_err() {
        let seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|elapsed| elapsed.as_nanos())
            .unwrap_or_default()
            ^ u128::from(std::process::id());
        for (index, byte) in buf.iter_mut().enumerate() {
            *byte = (seed >> ((index % 16) * 8)) as u8 ^ index as u8;
        }
    }
    buf.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// A random port in `[low, high)`.
pub fn random_port(low: u16, high: u16) -> u16 {
    let raw = u32::from_str_radix(&random_hex(4), 16).unwrap_or_default();
    low + (raw % u32::from(high - low)) as u16
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(id: &str, target: &str) -> WorkerRecord {
        WorkerRecord {
            id: id.into(),
            target: target.into(),
            label: "box".into(),
            version: None,
            remote_port: 40000,
            local_port: None,
            cloud_url: None,
            project: None,
        }
    }

    #[test]
    fn upserts_replace_by_id_and_a_corrupt_file_is_never_overwritten() {
        let dir = std::env::temp_dir().join(format!("mfw-store-{}", random_hex(6)));
        let store = Store::new(dir.join("personal-workers.json"));
        store.upsert(&record("a", "dev@box")).unwrap();
        let mut moved = record("a", "dev@box");
        moved.local_port = Some(50000);
        store.upsert(&moved).unwrap();
        store.upsert(&record("b", "other")).unwrap();
        assert_eq!(store.load().unwrap(), vec![moved, record("b", "other")]);
        assert_eq!(
            store.find_personal("other").unwrap().map(|r| r.id),
            Some("b".into())
        );

        std::fs::write(dir.join("personal-workers.json"), b"{not json").unwrap();
        assert_eq!(store.upsert(&record("c", "x")), Err(WorkerError::Storage));
        assert_eq!(
            std::fs::read(dir.join("personal-workers.json")).unwrap(),
            b"{not json"
        );
        let _ = std::fs::remove_dir_all(dir);
    }
}
