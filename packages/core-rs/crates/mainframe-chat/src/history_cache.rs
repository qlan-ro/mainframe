//! Persist converted history only while its source and dependency stamps remain current.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use mainframe_types::chat::ChatMessage;
use serde::{Deserialize, Serialize};

use crate::history_validation::SeenTranscript;
use crate::message_cache::SharedHistory;

/// How many chats' snapshots the cache directory keeps. Bounds disk use for
/// installs with a long chat history; newest-by-mtime wins a prune.
const DEFAULT_MAX_SNAPSHOTS: usize = 200;

/// The same bound in bytes: a long chat's snapshot alone can take over 100 MB.
const DEFAULT_MAX_BYTES: u64 = 1 << 30;

#[path = "history_cache_fingerprint.rs"]
mod fingerprint;
pub(crate) use fingerprint::HistoryFingerprint;

/// Written in field order: `fingerprint` first, so a stale snapshot is told
/// from the file's first bytes (`history_cache_peek.rs`). Files written before
/// it led hold it after `adapter_state` and `dependencies`; they still parse,
/// and the peek's limit decides whether they are served (see `HEAD_LIMIT`).
#[derive(Serialize, Deserialize)]
struct Snapshot {
    fingerprint: HistoryFingerprint,
    adapter_state: serde_json::Value,
    dependencies: Vec<mainframe_adapter_api::HistoryDependency>,
    #[serde(with = "shared_messages")]
    messages: SharedHistory,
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
    pub(crate) seen: std::sync::Mutex<std::collections::BTreeMap<String, SeenTranscript>>,
    /// The tail a paged first window showed, per chat, until the full load
    /// that follows it settles whether the client must resync.
    windows: std::sync::Mutex<std::collections::BTreeMap<String, Vec<crate::window_marker::Mark>>>,
    dir: PathBuf,
    pub(crate) max_snapshots: usize,
    max_bytes: u64,
}

impl HistorySnapshotCache {
    pub(crate) fn new(dir: PathBuf) -> Self {
        Self {
            validated: std::sync::Mutex::default(),
            served: std::sync::Mutex::default(),
            seen: std::sync::Mutex::default(),
            windows: std::sync::Mutex::default(),
            dir,
            max_snapshots: DEFAULT_MAX_SNAPSHOTS,
            max_bytes: DEFAULT_MAX_BYTES,
            #[cfg(test)]
            writes: std::sync::Mutex::default(),
        }
    }

    #[cfg(test)]
    fn with_limits(dir: PathBuf, max_snapshots: usize, max_bytes: u64) -> Self {
        Self {
            max_snapshots,
            max_bytes,
            ..Self::new(dir)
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
            .map(|snapshot| Arc::unwrap_or_clone(snapshot.messages))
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

    async fn write_logged(&self, chat_id: &str, snapshot: Snapshot) -> bool {
        let written = self.write_snapshot(chat_id, snapshot).await;
        if let Err(err) = &written {
            tracing::warn!(error = %err, chat_id, "write failed");
        }
        written.is_ok()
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
                messages: Arc::new(messages),
                dependencies: Vec::new(),
                adapter_state: serde_json::Value::Null,
                history_files: None,
            },
        )
        .await
    }

    /// Streams into the file, so the serialized text is never held whole.
    async fn write_snapshot(
        &self,
        chat_id: &str,
        snapshot: Snapshot,
    ) -> Result<(), SnapshotWriteError> {
        tokio::fs::create_dir_all(&self.dir).await?;
        mainframe_runtime::fs::write_atomic_streaming(
            &self.snapshot_path(chat_id),
            false,
            move |writer| serde_json::to_writer(writer, &snapshot).map_err(std::io::Error::from),
        )
        .await?;
        self.prune().await;
        Ok(())
    }

    /// Keeps only the newest `*.json` files by mtime that fit both bounds, and
    /// always the newest one. Runs after every write, so the directory never
    /// grows past them by more than the handful of writes in flight at once.
    async fn prune(&self) {
        let Ok(mut entries) = tokio::fs::read_dir(&self.dir).await else {
            return;
        };
        let mut files: Vec<(PathBuf, SystemTime, u64)> = Vec::new();
        while let Ok(Some(entry)) = entries.next_entry().await {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(meta) = entry.metadata().await
                && let Ok(modified) = meta.modified()
            {
                files.push((path, modified, meta.len()));
            }
        }
        files.sort_by_key(|(_, modified, _)| std::cmp::Reverse(*modified));
        let mut total = 0;
        for (index, (path, _, bytes)) in files.into_iter().enumerate() {
            total += bytes;
            if index < self.max_snapshots && (index == 0 || total <= self.max_bytes) {
                continue;
            }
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

mod shared_messages {
    use super::{Arc, ChatMessage, SharedHistory};
    use serde::{Deserialize as _, Deserializer, Serialize as _, Serializer};

    pub(super) fn serialize<S: Serializer>(m: &SharedHistory, out: S) -> Result<S::Ok, S::Error> {
        m.as_slice().serialize(out)
    }

    pub(super) fn deserialize<'de, D: Deserializer<'de>>(
        input: D,
    ) -> Result<SharedHistory, D::Error> {
        Vec::<ChatMessage>::deserialize(input).map(Arc::new)
    }
}

#[path = "history_cache_peek.rs"]
mod peek;
