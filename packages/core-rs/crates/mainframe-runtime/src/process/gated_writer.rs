//! A child's stdin writer whose lines may carry a last-moment gate.
//!
//! A filter that runs when a line comes off the queue decides too early for a
//! caller whose condition can change while the writer works: the filter's own
//! bookkeeping takes time, and the pipe can be full. A gated line is checked
//! again immediately before its first byte enters the pipe, and again after
//! every wait for room, so nothing goes out once the gate closes.
use std::future::poll_fn;
use std::pin::Pin;
use std::task::Poll;

use tokio::io::{AsyncWrite, AsyncWriteExt};

use super::pumps::{STDIN_QUEUE_CAPACITY, StdinWriter};

/// What the writer does with one queued line.
pub enum LineAdmission {
    Write,
    Skip,
    /// Write only while the gate still passes immediately before the line's
    /// first byte enters the pipe.
    Gated(Box<dyn WriteGate>),
}

pub trait WriteGate: Send {
    /// Checked immediately before the line's first byte enters the pipe, and
    /// again each time the pipe had no room. `false` drops the line, and the
    /// writer calls nothing further. Runs on the writer task: keep it cheap.
    fn admit(&mut self) -> bool;
    /// The line's first byte entered the pipe.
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

/// Writes `bytes` unless the gate closes before the first byte goes out.
/// Returns whether the line was written.
async fn write_gated<W: AsyncWrite + Unpin>(
    writer: &mut W,
    bytes: &[u8],
    gate: &mut dyn WriteGate,
) -> std::io::Result<bool> {
    let first = poll_fn(|cx| {
        if !gate.admit() {
            return Poll::Ready(Ok(None));
        }
        Pin::new(&mut *writer).poll_write(cx, bytes).map_ok(Some)
    })
    .await?;
    let Some(count) = first else {
        return Ok(false);
    };
    if count == 0 && !bytes.is_empty() {
        return Err(std::io::ErrorKind::WriteZero.into());
    }
    gate.committed();
    writer.write_all(&bytes[count..]).await?;
    Ok(true)
}

#[cfg(test)]
#[path = "gated_writer_tests.rs"]
mod tests;
