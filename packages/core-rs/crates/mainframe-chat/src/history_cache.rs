//! Persist converted history only while its source and dependency stamps remain current.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use mainframe_types::chat::ChatMessage;
use serde::{Deserialize, Serialize};

// Version 4 replaces inlined Claude child histories with parent row facts.
// Version 5 adds the sub-agent ids carried by those rows' agent facts.
// Version 6 appends each Claude child's last steps to its launching row and
// gives each Codex child step its own message under its card (#467).
// Version 7 records the work background notifications end (`endedTasks`) and
// keeps a notification that came while a turn ran out of that turn's group.
const FORMAT_VERSION: u32 = 7;

/// How many chats' snapshots the cache directory keeps. Bounds disk use for
/// installs with a long chat history; newest-by-mtime wins a prune.
const DEFAULT_MAX_SNAPSHOTS: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct SourceFingerprint {
    path: String,
    len: u64,
    mtime_ns: u64,
    identity: Option<[u64; 4]>,
}

/// What a cached load is pinned to: the exact files `load_history` would
/// read, at the size/mtime they had when the snapshot was written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct HistoryFingerprint {
    #[serde(default)]
    context: String,
    format_version: u32,
    daemon_version: String,
    /// Sorted by `path` — `history_sources`' own order isn't guaranteed
    /// stable (a directory listing), so comparing fingerprints structurally
    /// (`==`) would otherwise false-miss on a mere reordering.
    sources: Vec<SourceFingerprint>,
}

impl HistoryFingerprint {
    /// `None` when `sources` is empty (the adapter opted out — see the
    /// trait's own doc) or when any source can't be stat'd (deleted,
    /// permission error, or a pre-1970 mtime `SystemTime` can't subtract):
    /// both cases mean "do not cache" for this load, same as a disabled
    /// cache would.
    pub(crate) async fn compute(sources: &[PathBuf]) -> Option<Self> {
        if sources.is_empty() {
            return None;
        }
        let mut stats = Vec::with_capacity(sources.len());
        for path in sources {
            stats.push(stat(path).await?);
        }
        stats.sort_by(|a, b| a.path.cmp(&b.path));
        Some(Self {
            context: String::new(),
            format_version: FORMAT_VERSION,
            daemon_version: env!("CARGO_PKG_VERSION").to_string(),
            sources: stats,
        })
    }
}

async fn stat(path: &Path) -> Option<SourceFingerprint> {
    let source = mainframe_adapter_api::HistoryDependency::capture(path.to_path_buf()).await?;
    let mtime_ns = source
        .modified
        .duration_since(SystemTime::UNIX_EPOCH)
        .ok()?
        .as_nanos() as u64;
    Some(SourceFingerprint {
        path: path.to_string_lossy().into_owned(),
        len: source.len,
        mtime_ns,
        identity: source.identity,
    })
}

/// Written in field order: `fingerprint` first, so a stale snapshot is told
/// from the file's first bytes (`history_cache_peek.rs`). Files written before
/// it led hold it after `adapter_state` and `dependencies`; they still parse,
/// and the peek's limit decides whether they are served (see `HEAD_LIMIT`).
#[derive(Serialize, Deserialize)]
struct Snapshot {
    fingerprint: HistoryFingerprint,
    adapter_state: serde_json::Value,
    dependencies: Vec<mainframe_adapter_api::HistoryDependency>,
    messages: Vec<ChatMessage>,
    /// Older snapshots lack it; the scan then reads the transcript as before.
    #[serde(default)]
    history_files: Option<mainframe_adapter_api::CollectedHistoryFiles>,
}

/// A directory of `<chat_id>.json` snapshots under `<data_dir>/cache/history`
/// (`ProjectPaths::history_cache_dir`). Cheap to clone-share (`Arc`'d by
/// `ChatManager`); every method does its own async I/O, none of it blocking.
pub(crate) struct HistorySnapshotCache {
    #[cfg(test)]
    writes: std::sync::Mutex<Vec<tokio::task::JoinHandle<()>>>,
    pub(crate) validated:
        std::sync::Mutex<std::collections::BTreeMap<String, crate::HistoryValidation>>,
    pub(crate) served:
        std::sync::Mutex<std::collections::BTreeMap<String, crate::HistoryValidation>>,
    /// The tail a paged first window showed, per chat, until the full load
    /// that follows it settles whether the client must resync.
    windows: std::sync::Mutex<std::collections::BTreeMap<String, Vec<crate::window_marker::Mark>>>,
    dir: PathBuf,
    pub(crate) max_snapshots: usize,
}

impl HistorySnapshotCache {
    pub(crate) fn new(dir: PathBuf) -> Self {
        Self {
            validated: std::sync::Mutex::default(),
            served: std::sync::Mutex::default(),
            windows: std::sync::Mutex::default(),
            dir,
            max_snapshots: DEFAULT_MAX_SNAPSHOTS,
            #[cfg(test)]
            writes: std::sync::Mutex::default(),
        }
    }

    #[cfg(test)]
    fn with_max_snapshots(dir: PathBuf, max_snapshots: usize) -> Self {
        Self {
            validated: std::sync::Mutex::default(),
            served: std::sync::Mutex::default(),
            windows: std::sync::Mutex::default(),
            dir,
            max_snapshots,
            writes: std::sync::Mutex::default(),
        }
    }

    pub(crate) fn mark_window(&self, chat_id: &str, marker: Vec<crate::window_marker::Mark>) {
        let mut windows = self.windows.lock().unwrap_or_else(|e| e.into_inner());
        if windows.len() >= self.max_snapshots
            && !windows.contains_key(chat_id)
            && let Some(id) = windows.keys().next().cloned()
        {
            windows.remove(&id);
        }
        windows.insert(chat_id.to_owned(), marker);
    }

    pub(crate) fn take_window(&self, chat_id: &str) -> Option<Vec<crate::window_marker::Mark>> {
        self.windows
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(chat_id)
    }

    pub(super) fn snapshot_path(&self, chat_id: &str) -> PathBuf {
        self.dir.join(format!("{chat_id}.json"))
    }

    /// `None` on a missing file, a corrupt/unreadable file, or a fingerprint
    /// mismatch — every one of those is "reparse", never an error the caller
    /// has to handle specially.
    #[cfg(test)]
    pub(crate) async fn read(
        &self,
        chat_id: &str,
        expected: &HistoryFingerprint,
    ) -> Option<Vec<ChatMessage>> {
        self.read_candidate(chat_id, expected)
            .await
            .map(|snapshot| snapshot.messages)
    }

    async fn read_candidate(
        &self,
        chat_id: &str,
        expected: &HistoryFingerprint,
    ) -> Option<Snapshot> {
        // A stale snapshot is told from its first bytes, not a whole read.
        if self.peek_fingerprint(chat_id).await.as_ref() != Some(expected) {
            return None;
        }
        let bytes = tokio::fs::read(self.snapshot_path(chat_id)).await.ok()?;
        let snapshot: Snapshot =
            match tokio::task::spawn_blocking(move || serde_json::from_slice(&bytes))
                .await
                .ok()?
            {
                Ok(s) => s,
                Err(err) => {
                    tracing::warn!(error = ?err,
                        chat_id,
                        "corrupt snapshot, reparsing"
                    );
                    return None;
                }
            };
        if &snapshot.fingerprint != expected {
            return None;
        }
        for source in &snapshot.dependencies {
            if !source.is_current().await {
                return None;
            }
        }
        Some(snapshot)
    }

    /// Fire-and-forget: spawns the write (+ prune) so a cold load's caller
    /// never waits on it. A failed write only warns — the next cold load
    /// just reparses, same as if this cache didn't exist.
    fn write_in_background(self: &Arc<Self>, chat_id: String, snapshot: Snapshot) {
        let cache = Arc::clone(self);
        let handle = tokio::spawn(async move {
            cache.write_logged(&chat_id, snapshot).await;
        });
        #[cfg(test)]
        self.writes.lock().unwrap().push(handle);
        #[cfg(not(test))]
        drop(handle);
    }

    /// Writes `snapshot` and hands its messages back, so a caller that wants
    /// them afterwards never needs a second copy kept alive during the write.
    async fn write_logged(&self, chat_id: &str, snapshot: Snapshot) -> Option<Vec<ChatMessage>> {
        match self.write_snapshot(chat_id, snapshot).await {
            Ok(messages) => Some(messages),
            Err(err) => {
                tracing::warn!(error = %err, chat_id, "write failed");
                None
            }
        }
    }

    #[cfg(test)]
    pub(crate) async fn flush(&self) {
        let writes = std::mem::take(&mut *self.writes.lock().unwrap());
        for write in writes {
            write.await.unwrap();
        }
    }

    #[cfg(test)]
    async fn write(
        &self,
        chat_id: &str,
        fingerprint: HistoryFingerprint,
        messages: Vec<ChatMessage>,
    ) -> Result<(), SnapshotWriteError> {
        self.write_snapshot(
            chat_id,
            Snapshot {
                fingerprint,
                messages,
                dependencies: Vec::new(),
                adapter_state: serde_json::Value::Null,
                history_files: None,
            },
        )
        .await
        .map(drop)
    }

    /// Streams the snapshot straight into its file (the messages are
    /// borrowed by the serializer; neither a second copy of them nor the
    /// serialized text is ever held whole) and returns the messages once the
    /// file is written.
    async fn write_snapshot(
        &self,
        chat_id: &str,
        snapshot: Snapshot,
    ) -> Result<Vec<ChatMessage>, SnapshotWriteError> {
        tokio::fs::create_dir_all(&self.dir).await?;
        let snapshot = Arc::new(snapshot);
        let streamed = Arc::clone(&snapshot);
        mainframe_runtime::fs::write_atomic_streaming(
            &self.snapshot_path(chat_id),
            false,
            move |writer| serde_json::to_writer(writer, &*streamed).map_err(std::io::Error::from),
        )
        .await?;
        self.prune().await;
        let snapshot = Arc::into_inner(snapshot)
            .ok_or_else(|| std::io::Error::other("snapshot still shared after its write"))?;
        Ok(snapshot.messages)
    }

    /// Keeps only the newest `max_snapshots` `*.json` files by mtime. Runs
    /// after every write, so the directory never grows past the bound by
    /// more than the handful of writes in flight at once.
    async fn prune(&self) {
        let Ok(mut entries) = tokio::fs::read_dir(&self.dir).await else {
            return;
        };
        let mut files: Vec<(PathBuf, SystemTime)> = Vec::new();
        while let Ok(Some(entry)) = entries.next_entry().await {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(meta) = entry.metadata().await
                && let Ok(modified) = meta.modified()
            {
                files.push((path, modified));
            }
        }
        if files.len() <= self.max_snapshots {
            return;
        }
        files.sort_by_key(|(_, modified)| std::cmp::Reverse(*modified));
        for (path, _) in files.into_iter().skip(self.max_snapshots) {
            if let Err(err) = tokio::fs::remove_file(&path).await {
                tracing::warn!(error = ?err,
                    path = %path.display(),
                    "failed to prune an old snapshot"
                );
            }
        }
    }
}

#[cfg(test)]
#[path = "history_cache_tests.rs"]
mod tests;

/// Why a history snapshot could not be written; logged, never surfaced.
#[derive(Debug, thiserror::Error)]
enum SnapshotWriteError {
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Write(#[from] mainframe_runtime::fs::AtomicWriteError),
}

#[path = "history_cache_load.rs"]
mod load;

#[path = "history_cache_peek.rs"]
mod peek;
