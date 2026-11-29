//! A child's stdin writer whose lines may carry a final check that must hold
//! until the line's first bytes are in the pipe.
//!
//! A filter that runs when a line comes off the queue decides too early: the
//! condition can change between its check and the write. A gated line instead
//! runs its gate, and the gate makes the first write attempt itself, from
//! inside its check and under whatever locks that check holds. The attempt
//! never waits. When the pipe has no room, the gate returns with nothing
//! written, its locks released, and the writer runs the whole gate again once
//! the pipe has room. Once the first bytes are in, the rest of the line follows
//! even if the condition changed meanwhile.
//!
//! # Platforms
//!
//! The guarantee holds on Unix only. There Tokio's `ChildStdin` is a
//! nonblocking pipe, so a `poll_write` that returns `Ready(Ok(n))` has put
//! `n` bytes in the pipe, where the child can read them, and `Pending` means
//! the pipe is full.
//!
//! Elsewhere (Windows) Tokio's `ChildStdin` copies into its own buffer and a
//! background thread writes it later, so an accepted `poll_write` says
//! nothing about the pipe. There the writer is best effort: the gate's check
//! runs as on Unix and, when it passes, the line counts as accepted without
//! any write from inside the check. The whole line is written after the
//! gate returned, outside its locks, so provider work that starts between
//! the check and the write can still receive the line, and a full pipe is
//! never reported. Mainframe releases are macOS only.
use std::future::poll_fn;
use std::task::Poll;

use tokio::io::{AsyncWrite, AsyncWriteExt};

use super::pumps::{STDIN_QUEUE_CAPACITY, StdinWriter};

/// What the writer does with one queued line.
pub enum LineAdmission {
    Write,
    Skip,
    /// Write only if the gate's check passes, with the first bytes written
    /// from inside it.
    Gated(Box<dyn WriteGate>),
}

/// The result of a gate's one nonblocking attempt at a line's first bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FirstWrite {
    /// Some bytes of the line are in the pipe; the writer sends the rest.
    Accepted,
    /// The pipe had no room and nothing went out. The writer runs the gate
    /// again once there is room.
    Full,
    /// The write failed and nothing went out. The writer stops.
    Failed,
}

pub trait WriteGate: Send {
    /// Runs the caller's final check and, only if it passes, calls `write`
    /// once while the check's locks are still held: one nonblocking attempt
    /// at the line's first bytes. When the gate returns without calling
    /// `write`, the writer drops the line. After [`FirstWrite::Full`] the
    /// writer calls `admit` again once the pipe has room. Runs on the writer
    /// task: keep it cheap.
    fn admit(&mut self, write: &mut dyn FnMut() -> FirstWrite);
    /// The line's first bytes entered the pipe. Runs after `admit` returned,
    /// outside the check's locks.
    fn committed(&mut self) {}
}

/// The writer task stops at the first failed write or flush, closing the
/// queue so later writes report a closed stdin.
pub fn spawn_gated_writer<W>(
    writer: Option<W>,
    mut admit: impl FnMut(&[u8]) -> LineAdmission + Send + 'static,
) -> StdinWriter
where
    W: AsyncWrite + Unpin + Send + 'static,
{
    let (handle, mut receiver) = StdinWriter::channel(STDIN_QUEUE_CAPACITY);
    let Some(mut writer) = writer else {
        return handle;
    };
    tokio::spawn(async move {
        while let Some(bytes) = receiver.recv().await {
            let written = match admit(&bytes) {
                LineAdmission::Skip => continue,
                LineAdmission::Write => writer.write_all(&bytes).await.map(|()| true),
                LineAdmission::Gated(mut gate) => {
                    write_gated(&mut writer, &bytes, gate.as_mut()).await
                }
            };
            match written {
                Ok(true) => {}
                Ok(false) => continue,
                Err(error) => {
                    tracing::debug!(%error, "child stdin closed");
                    break;
                }
            }
            if let Err(error) = writer.flush().await {
                tracing::debug!(%error, "child stdin flush failed");
                break;
            }
        }
    });
    handle
}

/// Writes `bytes` if the gate admits them, with the first attempt made from
/// inside the gate. Returns whether the line was written.
async fn write_gated<W: AsyncWrite + Unpin>(
    writer: &mut W,
    bytes: &[u8],
    gate: &mut dyn WriteGate,
) -> std::io::Result<bool> {
    let first = poll_fn(|cx| {
        let mut attempt = None;
        gate.admit(&mut || {
            let poll = first_attempt(&mut *writer, cx, bytes);
            let outcome = match &poll {
                Poll::Ready(Ok(_)) => FirstWrite::Accepted,
                Poll::Ready(Err(_)) => FirstWrite::Failed,
                Poll::Pending => FirstWrite::Full,
            };
            attempt = Some(poll);
            outcome
        });
        match attempt {
            None => Poll::Ready(Ok(None)),
            Some(Poll::Pending) => Poll::Pending,
            Some(Poll::Ready(result)) => Poll::Ready(result.map(Some)),
        }
    })
    .await?;
    let Some(count) = first else {
        return Ok(false);
    };
    gate.committed();
    writer.write_all(&bytes[count..]).await?;
    Ok(true)
}

/// The one nonblocking attempt at a line's first bytes, made from inside the
/// gate. On Unix a nonblocking pipe takes the bytes now or reports `Pending`
/// when it is full (see the module docs).
#[cfg(unix)]
fn first_attempt<W: AsyncWrite + Unpin>(
    writer: &mut W,
    cx: &mut std::task::Context<'_>,
    bytes: &[u8],
) -> Poll<std::io::Result<usize>> {
    match std::pin::Pin::new(writer).poll_write(cx, bytes) {
        Poll::Ready(Ok(0)) if !bytes.is_empty() => {
            Poll::Ready(Err(std::io::ErrorKind::WriteZero.into()))
        }
        poll => poll,
    }
}

/// Best effort off Unix: an accepted `poll_write` would only mean Tokio
/// buffered the bytes, so nothing is written from inside the gate. The check
/// passing counts as accepted, and the whole line is written after the gate
/// returned (see the module docs).
#[cfg(not(unix))]
fn first_attempt<W: AsyncWrite + Unpin>(
    _writer: &mut W,
    _cx: &mut std::task::Context<'_>,
    _bytes: &[u8],
) -> Poll<std::io::Result<usize>> {
    Poll::Ready(Ok(0))
}

#[cfg(test)]
#[path = "gated_writer_tests.rs"]
mod tests;
