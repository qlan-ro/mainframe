use std::collections::{BTreeMap, HashMap};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use mainframe_adapter_api::HistoryDependency;
use mainframe_adapter_api::transcript_lookup::{FolderSessions, folder};
use mainframe_runtime::sync::KeyedMutex;
use mainframe_types::sync::LockExt as _;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Header {
    source: HistoryDependency,
    session_id: Option<String>,
}

#[derive(Default, PartialEq, Eq, Serialize, Deserialize)]
struct Index {
    version: u32,
    directory: PathBuf,
    files: BTreeMap<String, Header>,
}

/// One pass over a folder. A file seen before keeps its session unless its stamp moved.
struct Scan {
    index: Index,
    complete: bool,
    headers_read: usize,
}

impl Scan {
    fn of(directory: &Path, previous: &Index) -> Option<Self> {
        let before = HistoryDependency::capture_blocking(directory.into())?;
        let mut scan = Self {
            index: Index {
                version: 1,
                directory: directory.into(),
                ..Index::default()
            },
            complete: true,
            headers_read: 0,
        };
        for entry in std::fs::read_dir(directory).ok()? {
            let path = entry.ok()?.path();
            if path
                .extension()
                .is_some_and(|extension| extension == "jsonl")
            {
                scan.complete &= scan.add(path, previous).is_some();
            }
        }
        scan.complete &= HistoryDependency::capture_blocking(directory.into()) == Some(before);
        Some(scan)
    }

    fn add(&mut self, path: PathBuf, previous: &Index) -> Option<()> {
        let name = path.file_name()?.to_str()?.to_owned();
        let source = HistoryDependency::capture_blocking(path)?;
        let header = match previous.files.get(&name) {
            Some(header) if header.source == source => header.clone(),
            _ => {
                self.headers_read += 1;
                let session_id = read_header(&source.path)?;
                if HistoryDependency::capture_blocking(source.path.clone()).as_ref()
                    != Some(&source)
                {
                    self.complete = false;
                }
                Header { source, session_id }
            }
        };
        self.index.files.insert(name, header);
        Some(())
    }

    fn sessions(&self) -> FolderSessions {
        let mut files: HashMap<String, Vec<String>> = HashMap::new();
        for header in self.index.files.values() {
            if let Some(session) = &header.session_id {
                let path = header.source.path.to_string_lossy().into_owned();
                files.entry(session.clone()).or_default().push(path);
            }
        }
        FolderSessions {
            files,
            complete: self.complete,
        }
    }
}

/// `None` when the file can't be read up to its first entry.
fn read_header(path: &Path) -> Option<Option<String>> {
    #[derive(Deserialize)]
    struct SessionHeader {
        #[serde(rename = "sessionId")]
        session_id: Option<String>,
    }
    for line in BufReader::new(std::fs::File::open(path).ok()?).lines() {
        let line = line.ok()?;
        if !line.trim().is_empty() {
            let header = serde_json::from_str::<SessionHeader>(&line);
            return Some(header.ok().and_then(|header| header.session_id));
        }
    }
    Some(None)
}

pub(crate) struct HistorySourceIndex {
    directory: PathBuf,
    locks: Arc<KeyedMutex>,
    /// When each folder was last forgotten. A reader opened before that saves nothing about it.
    forgotten: Arc<Mutex<HashMap<String, Instant>>>,
    opened: Instant,
    #[cfg(test)]
    header_reads: std::sync::atomic::AtomicUsize,
}

impl HistorySourceIndex {
    pub(crate) fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            locks: Arc::default(),
            forgotten: Arc::default(),
            opened: Instant::now(),
            #[cfg(test)]
            header_reads: std::sync::atomic::AtomicUsize::new(0),
        }
    }

    /// The same index for a session opened now.
    pub(crate) fn reader(&self) -> Self {
        Self {
            locks: self.locks.clone(),
            forgotten: self.forgotten.clone(),
            ..Self::new(self.directory.clone())
        }
    }

    fn may_save(&self, key: &str) -> bool {
        let forgotten = self.forgotten.lock_recover();
        forgotten.get(key).is_none_or(|at| self.opened > *at)
    }

    /// The other files in `directory` that carry `session`'s id, and whether every file there could be placed.
    pub(crate) async fn related_files(
        &self,
        directory: &Path,
        session: &str,
    ) -> (Vec<String>, bool) {
        let Ok(directory) = tokio::fs::canonicalize(directory).await else {
            return (Vec::new(), false);
        };
        let listed = folder(directory.clone(), self.list(&directory)).await;
        let files = listed.files.get(session).cloned().unwrap_or_default();
        (files, listed.complete)
    }

    /// Deletes what was saved about `directory`.
    pub(crate) async fn forget(&self, directory: &Path) {
        let canonical = tokio::fs::canonicalize(directory).await;
        let key = key(&canonical.unwrap_or_else(|_| directory.to_owned()));
        let _guard = self.locks.acquire(&key).await;
        let path = self.directory.join(format!("{key}.json"));
        self.forgotten.lock_recover().insert(key, Instant::now());
        if let Err(error) = tokio::fs::remove_file(path).await
            && error.kind() != std::io::ErrorKind::NotFound
        {
            tracing::warn!(error = %error, "history source index was not deleted");
        }
    }

    async fn list(&self, directory: &Path) -> FolderSessions {
        let key = key(directory);
        let _guard = self.locks.acquire(&key).await;
        let path = self.directory.join(format!("{key}.json"));
        let previous = read_index(&path, directory).await;
        let target = directory.to_owned();
        let scanned = tokio::task::spawn_blocking(move || {
            let scan = Scan::of(&target, &previous)?;
            let changed = scan.index != previous;
            Some((scan, changed))
        })
        .await;
        let Ok(Some((scan, changed))) = scanned else {
            return FolderSessions::default();
        };
        #[cfg(test)]
        self.header_reads
            .fetch_add(scan.headers_read, std::sync::atomic::Ordering::Relaxed);
        tracing::debug!(
            files = scan.index.files.len(),
            headers_read = scan.headers_read,
            "listed a session folder"
        );
        let listed = scan.sessions();
        if listed.complete
            && changed
            && self.may_save(&key)
            && let Err(error) = self.save(&path, scan.index).await
        {
            tracing::warn!(error = %error, "history source index write failed");
        }
        listed
    }

    async fn save(&self, path: &Path, index: Index) -> Result<(), std::io::Error> {
        tokio::fs::create_dir_all(&self.directory).await?;
        let bytes = tokio::task::spawn_blocking(move || serde_json::to_vec(&index))
            .await
            .map_err(|error| std::io::Error::other(error.to_string()))??;
        mainframe_runtime::fs::write_atomic(path, &bytes, false)
            .await
            .map_err(std::io::Error::other)?;
        prune(&self.directory).await;
        Ok(())
    }
}

fn key(directory: &Path) -> String {
    let mut hash = DefaultHasher::new();
    directory.hash(&mut hash);
    format!("{:016x}", hash.finish())
}

async fn read_index(path: &Path, directory: &Path) -> Index {
    if let Ok(metadata) = tokio::fs::metadata(path).await
        && metadata.len() <= 8 * 1024 * 1024
        && let Ok(bytes) = tokio::fs::read(path).await
        && let Ok(Ok(index)) =
            tokio::task::spawn_blocking(move || serde_json::from_slice::<Index>(&bytes)).await
        && index.version == 1
        && index.directory == directory
    {
        return index;
    }
    Index::default()
}

async fn prune(directory: &Path) {
    let Ok(mut entries) = tokio::fs::read_dir(directory).await else {
        return;
    };
    let mut files = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        if entry
            .path()
            .extension()
            .is_none_or(|extension| extension != "json")
        {
            continue;
        }
        if let Ok(metadata) = entry.metadata().await
            && let Ok(modified) = metadata.modified()
        {
            files.push((modified, entry.path()));
        }
    }
    files.sort_by_key(|(modified, _)| std::cmp::Reverse(*modified));
    for (_, path) in files.into_iter().skip(200) {
        if let Err(error) = tokio::fs::remove_file(path).await {
            tracing::warn!(error = %error, "history source index pruning failed");
        }
    }
}

#[cfg(test)]
#[path = "history_source_index_tests.rs"]
mod tests;
