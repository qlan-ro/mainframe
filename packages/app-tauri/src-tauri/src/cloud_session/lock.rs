//! A file lock every running instance of the app respects. The system drops it
//! when a process ends, so a crash never leaves it behind.

use std::fs::{File, TryLockError};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use super::SessionError;

const POLL: Duration = Duration::from_millis(100);

type Held = Arc<Mutex<Option<(u64, File)>>>;

pub struct SharedLock {
    path: PathBuf,
    held: Held,
    next: AtomicU64,
}

impl SharedLock {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            held: Arc::default(),
            next: AtomicU64::new(1),
        }
    }

    /// Waits up to `wait` for the lock. The hold ends by itself after `limit`,
    /// so a page that never releases can't stop the other instances for good.
    pub async fn acquire(&self, wait: Duration, limit: Duration) -> Result<u64, SessionError> {
        let deadline = Instant::now() + wait;
        loop {
            if let Some(file) = self.try_open()? {
                let hold = self.next.fetch_add(1, Ordering::Relaxed);
                *self.held.lock().unwrap_or_else(PoisonError::into_inner) = Some((hold, file));
                let held = Arc::clone(&self.held);
                tokio::spawn(async move {
                    tokio::time::sleep(limit).await;
                    release(&held, hold);
                });
                return Ok(hold);
            }
            if Instant::now() >= deadline {
                return Err(SessionError::Busy);
            }
            tokio::time::sleep(POLL).await;
        }
    }

    pub fn release(&self, hold: u64) {
        release(&self.held, hold);
    }

    pub fn release_all(&self) {
        self.held
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take();
    }

    /// A new handle each time: the lock belongs to the handle, so it also
    /// excludes a second request inside this process.
    fn try_open(&self) -> Result<Option<File>, SessionError> {
        let dir = self.path.parent().ok_or(SessionError::Lock)?;
        std::fs::create_dir_all(dir).map_err(|_| SessionError::Lock)?;
        let file = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(&self.path)
            .map_err(|_| SessionError::Lock)?;
        match file.try_lock() {
            Ok(()) => Ok(Some(file)),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Error(_)) => Err(SessionError::Lock),
        }
    }
}

fn release(held: &Held, hold: u64) {
    let mut held = held.lock().unwrap_or_else(PoisonError::into_inner);
    if held.as_ref().is_some_and(|(current, _)| *current == hold) {
        held.take();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LONG: Duration = Duration::from_secs(60);
    const SHORT: Duration = Duration::from_millis(250);

    /// Two locks on one path stand for two running instances.
    fn instances(name: &str) -> (SharedLock, SharedLock) {
        let dir = std::env::temp_dir().join(format!("mf-lock-{}-{name}", std::process::id()));
        let path = dir.join("cloud-session.lock");
        (SharedLock::new(path.clone()), SharedLock::new(path))
    }

    #[tokio::test]
    async fn a_second_instance_waits_until_the_first_is_done() {
        let (first, second) = instances("wait");
        let hold = first.acquire(SHORT, LONG).await.unwrap();
        assert_eq!(second.acquire(SHORT, LONG).await, Err(SessionError::Busy));
        assert_eq!(first.acquire(SHORT, LONG).await, Err(SessionError::Busy));
        first.release(hold + 1);
        assert_eq!(second.acquire(SHORT, LONG).await, Err(SessionError::Busy));
        first.release(hold);
        assert!(second.acquire(SHORT, LONG).await.is_ok());
    }

    #[tokio::test]
    async fn an_abandoned_hold_ends_by_itself() {
        let (first, second) = instances("abandoned");
        first.acquire(SHORT, SHORT).await.unwrap();
        assert!(second.acquire(Duration::from_secs(5), LONG).await.is_ok());
    }

    #[tokio::test]
    async fn a_reloaded_page_frees_what_it_held() {
        let (first, second) = instances("reload");
        first.acquire(SHORT, LONG).await.unwrap();
        first.release_all();
        assert!(second.acquire(SHORT, LONG).await.is_ok());
    }
}
