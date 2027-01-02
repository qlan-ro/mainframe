use super::*;

pub(super) type Stamp = Result<(u64, u64, u64, i64, i64), std::io::ErrorKind>;

pub(super) fn stamp(result: std::io::Result<std::fs::Metadata>) -> Stamp {
    use std::os::unix::fs::MetadataExt;
    result
        .map(|m| (m.dev(), m.ino(), m.len(), m.ctime(), m.ctime_nsec()))
        .map_err(|e| e.kind())
}

impl FileWatcherService {
    // A native directory watch can follow a moved inode or lose it altogether.
    pub(super) fn monitor(&self, key: &str, path: &str) -> Option<JoinHandle<()>> {
        let rt = self.rt.as_ref()?;
        let weak = Arc::downgrade(&self.watchers);
        let broadcast = self.broadcast.clone();
        let key = key.to_owned();
        let path = path.to_owned();
        Some(rt.spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                let current = stamp(tokio::fs::metadata(&path).await);
                let Some(map) = weak.upgrade() else { return };
                if map
                    .lock_recover()
                    .get(&key)
                    .is_some_and(|entry| entry.stamp != current)
                {
                    schedule_emit(&map, &key, &broadcast, Some(&Handle::current()));
                }
            }
        }))
    }
}
