//! Live forwards. Each one is a supervised ssh master: when it exits for any
//! reason its entry goes away and the exit hook fires, so a dead forward is
//! never reported as connected and nothing reconnects behind the user's back.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use tokio::sync::oneshot;
use tokio::task::JoinHandle;

use super::ports::Master;

pub type ExitHook = Arc<dyn Fn(&str) + Send + Sync>;

struct Live {
    generation: u64,
    base_url: String,
    pid: Option<u32>,
    stop: oneshot::Sender<()>,
    supervisor: JoinHandle<()>,
}

pub struct Sessions {
    live: Mutex<HashMap<String, Live>>,
    next: AtomicU64,
    on_exit: ExitHook,
}

impl Sessions {
    pub fn new(on_exit: ExitHook) -> Arc<Self> {
        Arc::new(Self {
            live: Mutex::new(HashMap::new()),
            next: AtomicU64::new(1),
            on_exit,
        })
    }

    pub fn base_url(&self, id: &str) -> Option<String> {
        self.lock().get(id).map(|live| live.base_url.clone())
    }

    /// Whether `base_url` leads to a worker right now. Any program can take the port afterwards.
    pub fn holds(&self, base_url: &str) -> bool {
        self.lock().values().any(|live| live.base_url == base_url)
    }

    /// Takes ownership of a verified master and watches it until it exits or
    /// [`Sessions::stop`] is called.
    pub fn adopt<M: Master>(
        self: &Arc<Self>,
        id: &str,
        base_url: String,
        mut master: M,
        control_dir: PathBuf,
    ) {
        let generation = self.next.fetch_add(1, Ordering::Relaxed);
        let (stop, stopped) = oneshot::channel();
        let pid = master.pid();
        let sessions = Arc::clone(self);
        let worker = id.to_string();
        // Held until the entry is in: a master that ends at once must find it to take it out.
        let mut entries = self.lock();
        let supervisor = tokio::spawn(async move {
            tokio::select! {
                () = master.wait() => {}
                _ = stopped => master.kill().await,
            }
            let _ = std::fs::remove_dir_all(&control_dir);
            sessions.forget(&worker, generation);
        });
        let live = Live {
            generation,
            base_url,
            pid,
            stop,
            supervisor,
        };
        if let Some(previous) = entries.insert(id.to_string(), live) {
            let _ = previous.stop.send(());
        }
    }

    /// Closes the forward and waits until its ssh process is gone.
    pub async fn stop(&self, id: &str) {
        let Some(live) = self.lock().remove(id) else {
            return;
        };
        let _ = live.stop.send(());
        let _ = live.supervisor.await;
    }

    /// Quit path: signal every master without waiting for the runtime.
    pub fn kill_all_now(&self) {
        for live in self.lock().drain().map(|(_, live)| live) {
            #[cfg(unix)]
            if let Some(pid) = live.pid.and_then(|pid| libc::pid_t::try_from(pid).ok()) {
                // SAFETY: plain signal delivery to a child we spawned and still track.
                unsafe { libc::kill(pid, libc::SIGTERM) };
            }
            let _ = live.stop.send(());
        }
    }

    fn forget(&self, id: &str, generation: u64) {
        let removed = {
            let mut live = self.lock();
            let current = live
                .get(id)
                .is_some_and(|entry| entry.generation == generation);
            current.then(|| live.remove(id)).flatten()
        };
        if removed.is_some() {
            (self.on_exit)(id);
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Live>> {
        self.live
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    /// An ssh process that is over before anyone looks.
    struct Over;

    impl Master for Over {
        fn pid(&self) -> Option<u32> {
            None
        }
        fn exited(&mut self) -> bool {
            true
        }
        async fn wait(&mut self) {}
        async fn kill(&mut self) {}
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_forward_that_ends_at_once_is_not_kept() {
        const TIMES: u64 = 2000;
        let ended = Arc::new(AtomicU64::new(0));
        let count = Arc::clone(&ended);
        let sessions = Sessions::new(Arc::new(move |_| {
            count.fetch_add(1, Ordering::SeqCst);
        }));
        for id in 0..TIMES {
            let url = format!("http://127.0.0.1:{id}");
            sessions.adopt(&id.to_string(), url, Over, "/nonexistent".into());
        }
        let all = async {
            while ended.load(Ordering::SeqCst) < TIMES {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        };
        let _ = tokio::time::timeout(Duration::from_secs(10), all).await;
        assert_eq!(sessions.lock().len(), 0, "ended forwards are still listed");
    }
}
