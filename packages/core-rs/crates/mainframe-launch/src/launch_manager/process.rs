use tokio::io::AsyncReadExt as _;

use super::*;

/// Where one stream of one launch run delivers its output.
pub(super) struct OutputRun {
    pub(super) inner: Arc<Inner>,
    pub(super) name: String,
    pub(super) generation: u64,
    pub(super) stream: LaunchStream,
    /// The run's own stderr tail, kept for its exit log even after a restart.
    pub(super) stderr_tail: Option<Arc<Mutex<TailBuffer>>>,
}

pub(super) fn pump_output<R: tokio::io::AsyncRead + Unpin + Send + 'static>(
    reader: R,
    run: OutputRun,
) -> tokio::task::JoinHandle<()> {
    spawn_output_pump(reader, move |data| {
        if let Some(tail) = &run.stderr_tail {
            let mut tail = tail.lock_recover();
            for line in data.split('\n').filter(|line| !line.trim().is_empty()) {
                tail.push(line.to_string());
            }
        }
        let OutputRun {
            inner,
            name,
            generation,
            stream,
            ..
        } = &run;
        inner
            .state
            .publish_output(name, *generation, *stream, data, |data| {
                inner.emit_output(name, data, *stream);
            });
    })
}

struct OutputDecoder<F: FnMut(String)> {
    emit: F,
    pending: usize,
}

impl<F: FnMut(String)> Drop for OutputDecoder<F> {
    fn drop(&mut self) {
        if self.pending > 0 {
            (self.emit)("�".to_owned());
        }
    }
}

fn spawn_output_pump<R, F>(mut reader: R, emit: F) -> tokio::task::JoinHandle<()>
where
    R: tokio::io::AsyncRead + Unpin + Send + 'static,
    F: FnMut(String) + Send + 'static,
{
    tokio::spawn(async move {
        const READ_SIZE: usize = 8192;
        let mut buffer = [0; READ_SIZE + 3];
        let mut decoder = OutputDecoder { emit, pending: 0 };

        loop {
            let count = match reader
                .read(&mut buffer[decoder.pending..][..READ_SIZE])
                .await
            {
                Ok(0) => break,
                Ok(count) => count,
                Err(error) => {
                    tracing::debug!(%error, "child chunk reader closed");
                    break;
                }
            };
            let end = std::mem::take(&mut decoder.pending) + count;
            let complete = complete_utf8_prefix(&buffer[..end]);
            if complete > 0 {
                (decoder.emit)(String::from_utf8_lossy(&buffer[..complete]).into_owned());
            }
            buffer.copy_within(complete..end, 0);
            decoder.pending = end - complete;
        }
    })
}

async fn finish_output_pumps(pumps: Vec<tokio::task::JoinHandle<()>>) {
    for mut pump in pumps {
        if tokio::time::timeout(mainframe_runtime::process::PUMP_DRAIN_GRACE, &mut pump)
            .await
            .is_err()
        {
            pump.abort();
            // Cancellation drops the decoder and flushes its tail.
            let _ = pump.await; /* expected */
        }
    }
}

fn complete_utf8_prefix(bytes: &[u8]) -> usize {
    let mut offset = 0;
    while let Err(error) = std::str::from_utf8(&bytes[offset..]) {
        offset += error.valid_up_to();
        let Some(invalid_len) = error.error_len() else {
            return offset;
        };
        offset += invalid_len;
    }
    bytes.len()
}

#[cfg(test)]
#[path = "process_tests.rs"]
mod tests;

/// Everything the exit watcher needs to retire one launch process.
pub(super) struct ExitWatch {
    pub(super) inner: Arc<Inner>,
    pub(super) spawn_gate: Arc<tokio::sync::Mutex<bool>>,
    pub(super) name: String,
    pub(super) generation: u64,
    pub(super) pid: Option<u32>,
    pub(super) status: Arc<Mutex<LaunchProcessStatus>>,
    pub(super) stderr_tail: Arc<Mutex<TailBuffer>>,
    pub(super) exit_tx: watch::Sender<bool>,
    /// Resolves once `start` has recorded the pid in the child registry.
    pub(super) recorded: oneshot::Receiver<()>,
}

/// Reap the child, then retire it in two steps: the process entry is removed
/// and the exit published as soon as the pid is reaped, so a concurrent
/// `stop()` never signals a reaped (possibly reused) pid while the output
/// pumps finish; the final status is emitted only after the pumps delivered
/// their last chunk. The entry's removal lets a new start of the same name
/// begin during the drain, so the final status and the preview-tunnel stop
/// happen under the spawn gate and only while this start is still the
/// latest generation of the name.
pub(super) async fn wait_for_exit_task(
    mut child: tokio::process::Child,
    watch: ExitWatch,
    pumps: Vec<tokio::task::JoinHandle<()>>,
) {
    let ExitWatch {
        inner,
        spawn_gate,
        name,
        generation,
        pid,
        status,
        stderr_tail,
        exit_tx,
        recorded,
    } = watch;
    let code = child.wait().await.ok().and_then(|s| s.code());
    inner.processes.remove(&name);
    exit_tx.send_replace(true);
    // Forget the pid only after its record landed, or a child that exits
    // while the record is written would leave it stale. A task, so a slow
    // record does not hold up the final status.
    let registry = inner.clone();
    tokio::spawn(async move {
        // Err: the start task ended before recording; nothing to wait for.
        let _ = recorded.await; /* expected */
        registry.forget_spawn(pid).await;
    });

    finish_output_pumps(pumps).await;

    log_exit(&name, pid, code, &stderr_tail);

    let _gate = spawn_gate.lock().await;
    let current = inner.state.is_current(&name, generation);
    {
        // This process's own status always turns terminal, so its pending
        // port wait ends without marking the name `running`; the name's
        // status is published only while this start is still the latest.
        let mut guard = status.lock_recover();
        if *guard != LaunchProcessStatus::Stopped {
            *guard = if code == Some(0) {
                LaunchProcessStatus::Stopped
            } else {
                LaunchProcessStatus::Failed
            };
            if current {
                inner.state.set_status(&name, *guard);
                inner.emit_status(&name, *guard);
            }
        }
    }
    if !current {
        tracing::debug!(name = %name, pid = ?pid, "a newer start owns the name; leaving its status and tunnel alone");
        return;
    }

    inner.stop_preview(&name).await;
}

/// Poll `localhost:port` until it accepts a TCP connection or the process
/// exits/stops. Returns `true` if it timed out. Readiness is a TCP connect, not
/// an HTTP probe.
pub(super) async fn wait_for_port(
    port: u16,
    status: &Arc<Mutex<LaunchProcessStatus>>,
    timings: &LaunchTimings,
) -> bool {
    let start = Instant::now();
    loop {
        {
            let current = *status.lock_recover();
            if current == LaunchProcessStatus::Stopped || current == LaunchProcessStatus::Failed {
                return false;
            }
        }
        if start.elapsed() > timings.port_timeout {
            tracing::warn!(port, "port readiness timeout, proceeding anyway");
            return true;
        }
        if let Ok(Ok(_stream)) = tokio::time::timeout(
            Duration::from_secs(3),
            tokio::net::TcpStream::connect(("localhost", port)),
        )
        .await
        {
            return false;
        }
        sleep(timings.port_poll).await;
    }
}

pub(super) async fn wait_until_exited(rx: &mut watch::Receiver<bool>) {
    if *rx.borrow() {
        return;
    }
    while rx.changed().await.is_ok() {
        if *rx.borrow() {
            return;
        }
    }
}

/// Return once no process is left in the group led by `pid`. Call after the
/// leader is reaped: the group's id cannot name another group while any of
/// its members lives.
pub(super) async fn wait_until_group_gone(pid: Option<u32>) {
    const POLL: Duration = Duration::from_millis(50);
    let Some(pid) = pid else { return };
    while mainframe_runtime::process::is_group_alive(pid) {
        sleep(POLL).await;
    }
}

/// Signal a launch child's whole process group (pnpm/tsx spawn child trees),
/// falling back to the pid alone only when the group signal errors. A group
/// that no longer exists (`Ok(false)`) is not retried as a bare pid.
pub(super) fn signal_group(pid: Option<u32>, kind: Signal) {
    use mainframe_runtime::process::{Target, signal};
    let Some(pid) = pid else { return };
    let Err(group_error) = signal(Target::Group(pid), kind) else {
        return;
    };
    tracing::debug!(pid, %group_error, "launch group signal failed; signalling the pid");
    if let Err(error) = signal(Target::Pid(pid), kind) {
        tracing::warn!(pid, %error, "failed to signal launch child");
    }
}

fn log_exit(name: &str, pid: Option<u32>, code: Option<i32>, stderr_tail: &Arc<Mutex<TailBuffer>>) {
    let tail = stderr_tail.lock_recover();
    if code != Some(0) && !tail.is_empty() {
        tracing::warn!(
            name = %name,
            pid = ?pid,
            code = ?code,
            stderr = %tail.iter().cloned().collect::<Vec<_>>().join("\n"),
            "launch process failed"
        );
    } else {
        tracing::info!(name = %name, pid = ?pid, code = ?code, "launch process exited");
    }
}
