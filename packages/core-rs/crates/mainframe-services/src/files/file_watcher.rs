//! A `notify` watcher observes each subscribed file's parent directory and
//! filters events by filename. Directory watching survives atomic replacement
//! of the file and avoids single-file watch failures on macOS FSEvents. A 200 ms
//! debounce emits one trailing `file:changed` event per burst. Reference counts
//! keep each watcher alive until its final subscriber leaves.
//!
//! A watcher is never dropped while the map lock is held. On macOS, dropping
//! an FSEvents watcher joins its run-loop thread, and the run loop's
//! event callback takes the map lock, so dropping under the lock can hang.

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use mainframe_types::events::DaemonEvent;
use notify::{Config, EventKindMask, RecommendedWatcher, RecursiveMode, Watcher};
use tokio::runtime::Handle;
use tokio::task::JoinHandle;

const DEBOUNCE_MS: u64 = 200;

type BroadcastFn = Arc<dyn Fn(DaemonEvent) + Send + Sync>;
type WatcherMap = Mutex<HashMap<String, WatchEntry>>;

struct WatchEntry {
    // Held for its lifetime: dropping the watcher stops it (the field is never
    // read directly, but must outlive the subscription).
    _watcher: notify::RecommendedWatcher,
    ref_count: usize,
    debounce: Option<JoinHandle<()>>,
}

/// Manages per-file `notify` watchers on behalf of WS clients. Multiple clients
/// may watch the same path; reference counting ensures the watcher is created
/// once and torn down when the last subscriber leaves.
pub struct FileWatcherService {
    watchers: Arc<WatcherMap>,
    broadcast: BroadcastFn,
    rt: Option<Handle>,
}

impl FileWatcherService {
    pub fn new(broadcast: impl Fn(DaemonEvent) + Send + Sync + 'static) -> Self {
        Self {
            watchers: Arc::new(Mutex::new(HashMap::new())),
            broadcast: Arc::new(broadcast),
            rt: Handle::try_current().ok(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<String, WatchEntry>> {
        self.watchers.lock_recover()
    }

    #[cfg(test)]
    pub(crate) fn is_watching(&self, key: &str) -> bool {
        self.lock().contains_key(key)
    }

    /// Register a watch. `key` is the caller's identity for the subscription (the
    /// realpath'd path used for ref-counting, tear-down, and the emitted
    /// `file:changed` path — i.e. the client contract). `watch_path` is the path
    /// handed to `notify`.
    ///
    /// These differ on macOS: FSEvents can miss a real path under `/private/var`
    /// while the original `/var` symlink path still fires. The caller passes the
    /// real path as `key` for the wire event and the original path as `watch_path`.
    /// On paths without a symlinked prefix the two are equal.
    pub fn subscribe(&self, key: &str, watch_path: &str) -> bool {
        {
            let mut map = self.lock();
            if let Some(existing) = map.get_mut(key) {
                existing.ref_count += 1;
                tracing::debug!(
                    path = key,
                    ref_count = existing.ref_count,
                    "file watch ref++"
                );
                return true;
            }
        }

        let Some(watcher) = self.start_watcher(key, watch_path) else {
            return false;
        };

        // Another subscriber may have registered the same key while the
        // watcher was being set up; join it and drop ours outside the lock.
        let redundant = match self.lock().entry(key.to_string()) {
            Entry::Occupied(mut existing) => {
                existing.get_mut().ref_count += 1;
                Some(watcher)
            }
            Entry::Vacant(slot) => {
                slot.insert(WatchEntry {
                    _watcher: watcher,
                    ref_count: 1,
                    debounce: None,
                });
                None
            }
        };
        if redundant.is_none() {
            tracing::debug!(path = key, "file watch started");
        }
        drop(redundant);
        true
    }

    fn start_watcher(&self, key: &str, watch_path: &str) -> Option<notify::RecommendedWatcher> {
        // macOS FSEvents delivers no events for a single-file watch (and none at
        // all for a directory under the canonicalized `/private/var` form), so we
        // watch the file's parent directory in its original (pre-realpath) form and
        // filter events down to the target file by name. Linux inotify would accept
        // a single-file watch, but the directory form is correct on both. The dir
        // holds exactly one file with this name, so a name match is unambiguous.
        let target_name = Path::new(watch_path)
            .file_name()
            .map(std::ffi::OsStr::to_os_string);
        let watch_target = Path::new(watch_path)
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| Path::new(watch_path).to_path_buf());

        let handler = watch_handler(
            Arc::downgrade(&self.watchers),
            self.broadcast.clone(),
            self.rt.clone(),
            key.to_string(),
            target_name,
        );

        // Preserve close-after-write events without triggering a reload on reads.
        let config =
            Config::default().with_event_kinds(EventKindMask::CORE | EventKindMask::ACCESS_CLOSE);
        let mut watcher = match RecommendedWatcher::new(handler, config) {
            Ok(watcher) => watcher,
            Err(err) => {
                tracing::warn!(error = ?err,
                    path = %key,
                    "failed to start file watcher"
                );
                return None;
            }
        };

        if let Err(err) = watcher.watch(&watch_target, RecursiveMode::NonRecursive) {
            tracing::warn!(error = ?err,
                path = %watch_path,
                "failed to start file watcher"
            );
            return None;
        }
        Some(watcher)
    }

    pub fn unsubscribe(&self, absolute_path: &str) {
        // Decrement and remove under one lock, so a subscribe that arrives in
        // between cannot join an entry that is about to be torn down.
        let removed = {
            let mut map = self.lock();
            let Some(entry) = map.get_mut(absolute_path) else {
                return;
            };
            entry.ref_count = entry.ref_count.saturating_sub(1);
            tracing::debug!(
                path = absolute_path,
                ref_count = entry.ref_count,
                "file watch ref--"
            );
            if entry.ref_count > 0 {
                return;
            }
            map.remove(absolute_path)
        };
        if let Some(entry) = removed {
            stop_entry(entry);
            tracing::debug!(path = absolute_path, "file watch stopped");
        }
    }
}

fn schedule_emit(map: &Arc<WatcherMap>, path: &str, broadcast: &BroadcastFn, rt: Option<&Handle>) {
    let mut guard = map.lock_recover();
    let Some(entry) = guard.get_mut(path) else {
        return;
    };
    if let Some(handle) = entry.debounce.take() {
        handle.abort();
    }
    match rt {
        // No tokio runtime → emit immediately (debounce needs a runtime). Graceful.
        None => {
            drop(guard);
            (*broadcast)(DaemonEvent::FileChanged {
                path: path.to_string(),
            });
        }
        Some(rt) => {
            let weak = Arc::downgrade(map);
            let broadcast = broadcast.clone();
            let path_owned = path.to_string();
            let handle = rt.spawn(async move {
                tokio::time::sleep(Duration::from_millis(DEBOUNCE_MS)).await;
                let Some(map) = weak.upgrade() else {
                    return;
                };
                {
                    let mut guard = map.lock_recover();
                    // An abort cannot stop a timer already past its sleep: a newer
                    // event or the last unsubscribe replaced it.
                    let Some(entry) = guard
                        .get_mut(&path_owned)
                        .filter(|entry| is_current(entry.debounce.as_ref()))
                    else {
                        return;
                    };
                    entry.debounce = None;
                }
                tracing::debug!(
                    path = %path_owned,
                    "file changed, broadcasting"
                );
                (*broadcast)(DaemonEvent::FileChanged {
                    path: path_owned.clone(),
                });
            });
            entry.debounce = Some(handle);
        }
    }
}

/// Whether `handle` is the task this runs in.
fn is_current(handle: Option<&JoinHandle<()>>) -> bool {
    handle.map(JoinHandle::id) == tokio::task::try_id()
}

/// Cancel the pending emit and drop the watcher, which closes the
/// subscription. Call with the map lock released.
fn stop_entry(mut entry: WatchEntry) {
    if let Some(handle) = entry.debounce.take() {
        handle.abort();
    }
    drop(entry);
}

#[cfg(test)]
#[path = "file_watcher_tests.rs"]
mod tests;

fn watch_handler(
    weak: std::sync::Weak<WatcherMap>,
    broadcast: BroadcastFn,
    rt: Option<Handle>,
    path_for_cb: String,
    target_name: Option<std::ffi::OsString>,
) -> impl FnMut(notify::Result<notify::Event>) + Send + 'static {
    move |res: notify::Result<notify::Event>| match res {
        Ok(event) => {
            let hit = match &target_name {
                Some(name) => event
                    .paths
                    .iter()
                    .any(|p| p.file_name() == Some(name.as_os_str())),
                None => true,
            };
            if hit && let Some(map) = weak.upgrade() {
                schedule_emit(&map, &path_for_cb, &broadcast, rt.as_ref());
            }
        }
        // The entry stays: its subscribers still hold references, and this
        // callback runs on the watcher's own thread, which must not drop it.
        Err(err) => {
            tracing::warn!(error = ?err,
                path = %path_for_cb,
                "file watcher error"
            );
        }
    }
}
