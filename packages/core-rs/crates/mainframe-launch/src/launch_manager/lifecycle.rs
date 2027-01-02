use super::*;
use mainframe_types::time::now_iso8601;

impl LaunchManager {
    /// Records whether a session not sent yet started `name`.
    pub(super) fn note_start(&self, name: &str, unsent: bool) {
        if unsent {
            self.inner
                .unsent_starts
                .insert(name.to_string(), now_iso8601());
        } else {
            self.inner.unsent_starts.remove(name);
        }
    }

    /// Whether a process that an unsent session started at or after `since` still runs.
    pub fn runs_for_unsent_session(&self, since: &str) -> bool {
        self.inner.unsent_starts.iter().any(|start| {
            start.value().as_str() >= since && self.inner.processes.contains_key(start.key())
        })
    }

    pub fn has_processes(&self) -> bool {
        !self.inner.processes.is_empty()
    }

    /// Stop `name`'s process group. A task, so a caller that stops waiting
    /// (a dropped HTTP request) cannot cut the SIGKILL escalation short.
    pub async fn stop(&self, name: &str) {
        let inner = self.inner.clone();
        let name = name.to_string();
        if let Err(error) = tokio::spawn(async move { inner.stop(&name).await }).await {
            tracing::warn!(%error, "launch stop task failed");
        }
    }

    pub async fn stop_all(&self) {
        let names: Vec<String> = self
            .inner
            .processes
            .iter()
            .map(|e| e.key().clone())
            .collect();
        let mut tasks = tokio::task::JoinSet::new();
        for name in names {
            let inner = self.inner.clone();
            tasks.spawn(async move { inner.stop(&name).await });
        }
        while let Some(result) = tasks.join_next().await {
            if let Err(err) = result {
                tracing::warn!(error = ?err, "launch stop task failed");
            }
        }
        // A stop whose leader was already reaped is no longer listed, but
        // may still be waiting to SIGKILL the rest of its group.
        let stops: Vec<_> = self
            .inner
            .stops
            .iter()
            .map(|entry| entry.value().clone())
            .collect();
        for stop in stops {
            drop(stop.lock().await);
        }
    }

    pub fn get_status(&self, name: &str) -> LaunchProcessStatus {
        self.inner.state.get_status(name)
    }

    pub fn get_all_statuses(&self) -> HashMap<String, LaunchProcessStatus> {
        self.inner.state.get_all_statuses()
    }

    /// The port of the page each running launch printed the address of.
    pub fn pages(&self) -> HashMap<String, u16> {
        self.inner.state.pages()
    }

    /// Buffered stdout/stderr for a config, oldest first.
    pub fn get_output_buffer(&self, name: &str) -> Vec<LaunchOutputEntry> {
        self.inner.state.get_output_buffer(name)
    }
}

impl Inner {
    /// Held from the stop's start until the old group is gone, so a start of
    /// the same name cannot spawn while the old group still holds its port.
    pub(super) fn stop_lock(&self, name: &str) -> Arc<tokio::sync::Mutex<Option<Instant>>> {
        self.stops.entry(name.to_string()).or_default().clone()
    }

    async fn stop(&self, name: &str) {
        let lock = self.stop_lock(name);
        let mut stopped = lock.lock().await;
        let (status, pid, mut exit_rx) = {
            let Some(managed) = self.processes.get(name) else {
                return;
            };
            (managed.status.clone(), managed.pid, managed.exit_rx.clone())
        };

        *status.lock_recover() = LaunchProcessStatus::Stopped;
        self.state.set_status(name, LaunchProcessStatus::Stopped);
        self.emit_status(name, LaunchProcessStatus::Stopped);

        // The preview tunnel and the process group stop concurrently, so a
        // stubborn one does not delay the other's grace period.
        let stop_tunnel = self.stop_preview(name);
        let stop_process = async {
            use mainframe_runtime::process::{Terminated, terminate_with};
            tracing::info!(name, pid = ?pid, "stopping launch process (SIGTERM)");
            // A member that ignores SIGTERM outlives a leader that does not,
            // so the stop waits for the whole group before skipping SIGKILL.
            let group_exited = async {
                wait_until_exited(&mut exit_rx).await;
                wait_until_group_gone(pid).await;
            };
            let result = terminate_with(
                |kind| {
                    if kind == Signal::Kill {
                        tracing::warn!(
                            name,
                            "process group did not exit after SIGTERM, sending SIGKILL"
                        );
                    }
                    signal_group(pid, kind);
                    Ok(())
                },
                self.timings.stop_grace,
                group_exited,
            )
            .await;
            // SIGKILL cannot be ignored; wait for the exit watcher to reap it.
            if matches!(result, Ok(Terminated::StillRunning)) {
                wait_until_exited(&mut exit_rx).await;
            }
        };
        tokio::join!(stop_tunnel, stop_process);
        *stopped = Some(Instant::now());
        tracing::info!(name, pid = ?pid, "launch process stopped");
    }
}
