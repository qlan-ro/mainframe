//! Parsed sub-agent transcripts kept between pages, lazy image fetches and
//! expands, bounded by the size of their files and by idle time.

use std::collections::VecDeque;
use std::path::Path;
use std::sync::{Arc, LazyLock, Mutex, Once};
use std::time::{Duration, Instant, SystemTime};

use mainframe_types::chat::ChatMessage;
use mainframe_types::sync::LockExt as _;

pub(super) type Messages = Arc<Vec<ChatMessage>>;

/// Holds the 25 MB child of the largest benchmarked session with room to
/// spare. A parsed child takes about 0.6–1.0x its file size in memory.
pub(super) const CACHE_BUDGET_BYTES: u64 = 32 * 1024 * 1024;
/// A child nobody has paged, expanded or fetched an image from for this long
/// is dropped.
const IDLE_EVICTION: Duration = Duration::from_secs(10 * 60);
const SWEEP_INTERVAL: Duration = Duration::from_secs(60);

static CACHE: LazyLock<Mutex<ChildCache>> =
    LazyLock::new(|| Mutex::new(ChildCache::new(CACHE_BUDGET_BYTES)));
static SWEEPER: Once = Once::new();

/// One version of a file: its length, its mtime, and which file it is (device
/// and inode), so a file replaced by another reads as changed.
#[derive(PartialEq, Eq)]
pub(super) struct Stamp(
    pub(super) u64,
    pub(super) SystemTime,
    pub(super) Option<(u64, u64)>,
);

impl Stamp {
    pub(super) fn read(path: &Path) -> std::io::Result<Self> {
        let metadata = std::fs::symlink_metadata(path)?;
        if !metadata.is_file() {
            return Err(std::io::ErrorKind::NotFound.into());
        }
        #[cfg(unix)]
        let identity = {
            use std::os::unix::fs::MetadataExt as _;
            Some((metadata.dev(), metadata.ino()))
        };
        #[cfg(not(unix))]
        let identity = None;
        Ok(Self(metadata.len(), metadata.modified()?, identity))
    }

    /// The same file, grown since `self`: the only change a cached parse is
    /// carried on through. Any other change is read again from the start.
    pub(super) fn grew_into(&self, next: &Self) -> bool {
        self.2 == next.2 && next.0 > self.0
    }
}

pub(super) struct ChildEntry {
    pub(super) path: String,
    pub(super) stamp: Stamp,
    pub(super) messages: Messages,
    /// Where the parse stopped, so a grown file is read on from there.
    pub(super) parse: super::ParseState,
}

/// The cached messages when the file is unchanged; otherwise the entry the
/// file has changed since, taken out of the cache for the caller to carry on.
pub(super) fn lookup(path: &str, stamp: &Stamp) -> Result<Messages, Option<Arc<ChildEntry>>> {
    CACHE
        .lock_recover()
        .lookup(path, stamp, Instant::now())
        .map(|entry| Arc::clone(&entry.messages))
}

pub(super) fn keep(entry: Arc<ChildEntry>) {
    CACHE.lock_recover().insert(entry, Instant::now());
    // A thread that wakes once a minute, so an idle child is dropped even when
    // no other sub-agent is opened after it.
    SWEEPER.call_once(|| {
        let spawned = std::thread::Builder::new()
            .name("subagent-cache-sweep".into())
            .spawn(|| {
                loop {
                    std::thread::sleep(SWEEP_INTERVAL);
                    CACHE.lock_recover().evict_idle(Instant::now());
                }
            });
        // Without it, idle children still go whenever the cache is next used.
        if let Err(error) = spawned {
            tracing::warn!(%error, "sub-agent cache sweeper did not start");
        }
    });
}

struct Cached {
    entry: Arc<ChildEntry>,
    used: Instant,
}

/// Most recently used first; evicts from the back once the files' bytes pass
/// the budget. The latest child larger than the whole budget is kept on its own
/// slot, so its pages, lazy images and expands don't parse it again each time.
pub(super) struct ChildCache {
    entries: VecDeque<Cached>,
    bytes: u64,
    budget: u64,
    oversized: Option<Cached>,
}

impl ChildCache {
    const fn new(budget: u64) -> Self {
        Self {
            entries: VecDeque::new(),
            bytes: 0,
            budget,
            oversized: None,
        }
    }

    fn take(&mut self, path: &str) -> Option<Arc<ChildEntry>> {
        if self
            .oversized
            .as_ref()
            .is_some_and(|cached| cached.entry.path == path)
        {
            return self.oversized.take().map(|cached| cached.entry);
        }
        let index = self
            .entries
            .iter()
            .position(|cached| cached.entry.path == path)?;
        let cached = self.entries.remove(index)?;
        self.bytes -= cached.entry.cache_cost();
        Some(cached.entry)
    }

    #[cfg(test)]
    fn get(&mut self, path: &str, stamp: &Stamp, now: Instant) -> Option<Arc<ChildEntry>> {
        self.lookup(path, stamp, now).ok()
    }

    fn lookup(
        &mut self,
        path: &str,
        stamp: &Stamp,
        now: Instant,
    ) -> Result<Arc<ChildEntry>, Option<Arc<ChildEntry>>> {
        self.evict_idle(now);
        let entry = self.take(path).ok_or(None)?;
        if &entry.stamp != stamp {
            return Err(Some(entry));
        }
        self.insert(Arc::clone(&entry), now);
        Ok(entry)
    }

    fn insert(&mut self, entry: Arc<ChildEntry>, now: Instant) {
        self.evict_idle(now);
        self.take(&entry.path);
        let cached = Cached { entry, used: now };
        if cached.entry.cache_cost() > self.budget {
            self.oversized = Some(cached);
            return;
        }
        self.bytes += cached.entry.cache_cost();
        self.entries.push_front(cached);
        while self.bytes > self.budget
            && let Some(evicted) = self.entries.pop_back()
        {
            self.bytes -= evicted.entry.cache_cost();
        }
    }

    fn evict_idle(&mut self, now: Instant) {
        let fresh = |cached: &Cached| now.saturating_duration_since(cached.used) < IDLE_EVICTION;
        self.oversized = self.oversized.take().filter(fresh);
        self.entries.retain(fresh);
        self.bytes = self
            .entries
            .iter()
            .map(|cached| cached.entry.cache_cost())
            .sum();
    }
}

const MIN_ENTRY_BYTES: u64 = 4096;

impl ChildEntry {
    fn cache_cost(&self) -> u64 {
        self.stamp.0.max(MIN_ENTRY_BYTES)
    }
}

#[cfg(test)]
#[path = "history_child_cache_tests_budget.rs"]
mod tests;
