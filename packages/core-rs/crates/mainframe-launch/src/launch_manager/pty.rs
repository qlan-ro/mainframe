use super::{LaunchManager, LaunchProcessStatus, LockExt};
use pty_process::{Command, OwnedReadPty, OwnedWritePty, Size};
use std::io;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt as _;
use tokio::process::Child;

const INTERRUPT: u8 = 0x03;
const INPUT_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Clone)]
pub(super) struct Terminal {
    input: Arc<tokio::sync::Mutex<OwnedWritePty>>,
    interrupted: Arc<Mutex<Option<Instant>>>,
    run: String,
}

impl Terminal {
    /// The child leads its own session and process group on a new terminal.
    pub(super) fn spawn(command: Command) -> io::Result<(Child, Self, OwnedReadPty)> {
        let (pty, child_end) = pty_process::open().map_err(io::Error::other)?;
        pty.resize(Size::new(24, 80)).map_err(io::Error::other)?;
        let child = command.spawn(child_end).map_err(|error| match error {
            pty_process::Error::Io(error) => error,
            other => io::Error::other(other),
        })?;
        let (output, input) = pty.into_split();
        let terminal = Self {
            input: Arc::new(tokio::sync::Mutex::new(input)),
            interrupted: Arc::default(),
            run: nanoid::nanoid!(),
        };
        Ok((child, terminal, output))
    }

    /// Whether ⌃C was typed within `window`, so an exit now is a stop and not a crash.
    pub(super) fn interrupted_within(&self, window: Duration) -> bool {
        self.interrupted
            .lock_recover()
            .is_some_and(|at| at.elapsed() <= window)
    }

    async fn send(&self, data: &[u8], size: Option<(u16, u16)>) -> io::Result<()> {
        let mut input = self.input.lock().await;
        if let Some((cols, rows)) = size {
            if cols == 0 || rows == 0 {
                return Err(io::ErrorKind::InvalidInput.into());
            }
            input
                .resize(Size::new(rows, cols))
                .map_err(io::Error::other)?;
        }
        if data.contains(&INTERRUPT) {
            *self.interrupted.lock_recover() = Some(Instant::now());
        }
        input.write_all(data).await
    }
}

impl LaunchManager {
    fn terminal(&self, name: &str) -> Option<Terminal> {
        let entry = self.inner.processes.get(name)?;
        let status = *entry.status.lock_recover();
        matches!(
            status,
            LaunchProcessStatus::Running | LaunchProcessStatus::Starting
        )
        .then(|| entry.terminal.clone())
    }

    pub async fn terminal_run(&self, name: &str) -> Option<String> {
        let _gate = self.spawn_gate.lock().await;
        self.terminal(name).map(|terminal| terminal.run)
    }

    pub async fn terminal_input(
        &self,
        name: &str,
        run: &str,
        data: &str,
        size: Option<(u16, u16)>,
    ) -> io::Result<()> {
        let terminal = self
            .terminal(name)
            .filter(|terminal| terminal.run == run)
            .ok_or(io::ErrorKind::NotConnected)?;
        tokio::time::timeout(INPUT_TIMEOUT, terminal.send(data.as_bytes(), size))
            .await
            .map_err(|_| io::ErrorKind::TimedOut)?
    }
}
