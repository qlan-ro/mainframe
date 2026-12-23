use crate::{Channel, Error, Kind, Side};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

pub const MAX_TRANSFER: u64 = 50_000_000;
const CHUNK: usize = 32 * 1024;
const WINDOW: u64 = 6 * CHUNK as u64;

impl Channel {
    pub async fn send_transfer(
        mut self,
        mut source: impl AsyncRead + Unpin,
        size: u64,
    ) -> Result<(), Error> {
        if self.kind != Kind::Handoff || self.side != Side::Owner {
            return Err(Error::Protocol);
        }
        if size > MAX_TRANSFER {
            return Err(Error::Size);
        }
        self.send(&size.to_be_bytes()).await?;
        let mut buf = vec![0; CHUNK];
        let mut sent = 0;
        while sent < size {
            let count = CHUNK.min((size - sent) as usize);
            source.read_exact(&mut buf[..count]).await?;
            self.send(&buf[..count]).await?;
            sent += count as u64;
            if sent.is_multiple_of(WINDOW)
                && sent < size
                && self.recv().await? != sent.to_be_bytes()
            {
                return Err(Error::Protocol);
            }
        }
        if source.read(&mut buf[..1]).await? != 0 {
            return Err(Error::Size);
        }
        self.send(b"done").await?;
        if self.recv().await? != b"received" {
            return Err(Error::Protocol);
        }
        Ok(())
    }

    pub async fn receive_transfer(
        mut self,
        mut target: impl AsyncWrite + Unpin,
    ) -> Result<u64, Error> {
        if self.kind != Kind::Handoff || self.side != Side::Viewer {
            return Err(Error::Protocol);
        }
        let size = u64::from_be_bytes(self.recv().await?.try_into().map_err(|_| Error::Protocol)?);
        if size > MAX_TRANSFER {
            return Err(Error::Size);
        }
        let mut written = 0;
        while written < size {
            let bytes = self.recv().await?;
            if bytes.len() != CHUNK.min((size - written) as usize) {
                return Err(Error::Size);
            }
            target.write_all(&bytes).await?;
            written += bytes.len() as u64;
            if written.is_multiple_of(WINDOW) && written < size {
                self.send(&written.to_be_bytes()).await?;
            }
        }
        if self.recv().await? != b"done" {
            return Err(Error::Protocol);
        }
        target.flush().await?;
        self.send(b"received").await?;
        Ok(written)
    }
}
