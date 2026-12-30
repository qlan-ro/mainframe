//! What a cached history snapshot is pinned to: the files the load reads, at
//! the size, mtime and identity they had, and the cache format and daemon
//! version that wrote it.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

// Version 4 replaces inlined Claude child histories with parent row facts.
// Version 5 adds the sub-agent ids carried by those rows' agent facts.
// Version 6 appends each Claude child's last steps to its launching row and
// gives each Codex child step its own message under its card (#467).
// Version 7 records the work background notifications end (`endedTasks`) and
// keeps a notification that came while a turn ran out of that turn's group.
// Version 8 omits Claude rejection aborts from history.
// Version 9 excludes the inherited dispatch from Claude fork previews.
// Version 10 changes how Codex tool results and file edits are kept.
// Version 11 ends the work of a notification a running turn took in, and of
// each notification that one reply answers.
const FORMAT_VERSION: u32 = 11;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct SourceFingerprint {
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
    pub(super) context: String,
    pub(super) format_version: u32,
    pub(super) daemon_version: String,
    /// Sorted by `path` — `history_sources`' own order isn't guaranteed
    /// stable (a directory listing), so comparing fingerprints structurally
    /// (`==`) would otherwise false-miss on a mere reordering.
    pub(super) sources: Vec<SourceFingerprint>,
}

impl HistoryFingerprint {
    /// For a cache that keeps its own format number and outlives an app update.
    pub(crate) fn ignore_app_version(&mut self) {
        self.daemon_version = env!("CARGO_PKG_VERSION").to_string();
    }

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
