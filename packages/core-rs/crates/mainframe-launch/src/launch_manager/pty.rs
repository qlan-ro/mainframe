use super::{LaunchManager, LaunchProcessStatus, LockExt};
use nix::pty::openpty;
use rustix::fs::{OFlags, fcntl_setfl};
use rustix::io::{FdFlags, fcntl_setfd};
use rustix::termios::{Winsize, tcsetwinsize};
use std::fs::File;
use std::io::{self, Read, Write};
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll, ready};
use tokio::io::unix::AsyncFd;
use tokio::io::{AsyncRead, ReadBuf};
use tokio::process::{Child, Command};

#[derive(Clone)]
pub(super) struct Terminal {
    master: Arc<AsyncFd<File>>,
    run: String,
}

impl Terminal {
    pub(super) fn spawn(mut command: Command) -> io::Result<(Child, Self)> {
        let pair = openpty(None, None).map_err(io::Error::from)?;
        fcntl_setfd(&pair.master, FdFlags::CLOEXEC)?;
        fcntl_setfd(&pair.slave, FdFlags::CLOEXEC)?;
        fcntl_setfl(&pair.master, OFlags::NONBLOCK)?;
        #[expect(
            deprecated,
            reason = "The File owns one stable descriptor. AsyncFd::register requires unsafe code."
        )]
        let terminal = Self {
            master: Arc::new(AsyncFd::new(File::from(pair.master))?),
            run: nanoid::nanoid!(),
        };
        terminal.resize(80, 24)?;
        let child = command
            .stdin(pair.slave.try_clone()?)
            .stdout(pair.slave.try_clone()?)
            .stderr(pair.slave)
            .spawn()?;
        Ok((child, terminal))
    }

    fn resize(&self, cols: u16, rows: u16) -> io::Result<()> {
        if cols == 0 || rows == 0 {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let size = Winsize {
            ws_row: rows,
            ws_col: cols,
            ws_xpixel: 0,
            ws_ypixel: 0,
        };
        Ok(tcsetwinsize(self.master.get_ref(), size)?)
    }

    async fn write(&self, mut bytes: &[u8]) -> io::Result<()> {
        while !bytes.is_empty() {
            let mut guard = self.master.writable().await?;
            if let Ok(result) = guard.try_io(|fd| fd.get_ref().write(bytes)) {
                let sent = result?;
                if sent == 0 {
                    return Err(io::ErrorKind::WriteZero.into());
                }
                bytes = &bytes[sent..];
            }
        }
        Ok(())
    }
}

impl AsyncRead for Terminal {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        loop {
            let mut guard = ready!(self.master.poll_read_ready(cx))?;
            if let Ok(result) = guard.try_io(|fd| fd.get_ref().read(buf.initialize_unfilled())) {
                buf.advance(result?);
                return Poll::Ready(Ok(()));
            }
        }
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
        if let Some((cols, rows)) = size {
            terminal.resize(cols, rows)?;
        }
        tokio::time::timeout(
            std::time::Duration::from_secs(3),
            terminal.write(data.as_bytes()),
        )
        .await
        .map_err(|_| io::ErrorKind::TimedOut)?
    }
}
