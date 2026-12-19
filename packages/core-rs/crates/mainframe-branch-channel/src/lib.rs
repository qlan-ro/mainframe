//! Answers a viewer's data-only WebRTC offer and streams branch snapshots over
//! the negotiated `view` channel, using the framing of the UI's `frames.ts`.
#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "test fixtures use known valid input"
    )
)]

mod driver;
mod host;
mod offer;
#[cfg(test)]
mod tests;

use std::net::IpAddr;
use std::time::Duration;

use tokio::sync::{Mutex, mpsc, oneshot, watch};

/// Largest encoded frame the viewer accepts.
pub const FRAME_LIMIT: usize = 2 * 1024 * 1024;
pub(crate) const CHUNK: usize = 16 * 1024;
const OPEN_WAIT: Duration = Duration::from_secs(5);
const CLOSE_WAIT: Duration = Duration::from_secs(2);

#[derive(Debug, thiserror::Error)]
pub enum ChannelError {
    #[error("the offer is not a data-only WebRTC offer")]
    InvalidOffer,
    #[error("no local network address to offer")]
    NoHostAddress,
    #[error("network error")]
    Network(#[source] std::io::Error),
    #[error("a frame must hold 1 byte to 2 MiB")]
    FrameSize,
    #[error("the connection did not keep up in time")]
    Timeout,
    #[error("the connection is closed")]
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum State {
    Connecting,
    Open,
    Closed,
}

pub(crate) enum Command {
    Send(Vec<u8>, oneshot::Sender<Result<(), ChannelError>>),
    Close,
}

/// The send-only end of one viewer's connection. Dropping it closes the connection.
pub struct Channel {
    commands: mpsc::Sender<Command>,
    state: watch::Receiver<State>,
    turn: Mutex<()>,
}

/// Answers `offer` with host candidates only and starts the connection.
///
/// Returns the complete answer SDP; no candidates trickle afterwards.
pub async fn answer(offer: &str, local_service: bool) -> Result<(String, Channel), ChannelError> {
    let addresses = if local_service {
        vec![IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)]
    } else {
        host::addresses()?
    };
    answer_on(offer, addresses).await
}

pub(crate) async fn answer_on(
    offer: &str,
    addresses: Vec<IpAddr>,
) -> Result<(String, Channel), ChannelError> {
    let offer = offer::parse(offer).await?;
    let sockets = host::bind(&addresses).await?;
    let (rtc, channel_id, answer) = offer::accept(offer, &sockets)?;
    let (commands, receiver) = mpsc::channel(4);
    let (state_tx, state) = watch::channel(State::Connecting);
    tokio::spawn(driver::run(rtc, channel_id, sockets, receiver, state_tx));
    let channel = Channel {
        commands,
        state,
        turn: Mutex::new(()),
    };
    Ok((answer, channel))
}

impl Channel {
    /// Sends one encoded frame as 16 KiB binary chunks followed by `"end"`.
    ///
    /// Waits up to 5 s for the channel to open, then until the frame is queued
    /// behind at most 128 KiB of unacknowledged data. Concurrent calls queue in order.
    pub async fn send(&self, frame: &[u8]) -> Result<(), ChannelError> {
        if frame.is_empty() || frame.len() > FRAME_LIMIT {
            return Err(ChannelError::FrameSize);
        }
        let _turn = self.turn.lock().await;
        self.opened().await?;
        let (done, result) = oneshot::channel();
        self.commands
            .send(Command::Send(frame.to_vec(), done))
            .await
            .map_err(|_| ChannelError::Closed)?;
        result.await.unwrap_or(Err(ChannelError::Closed))
    }

    pub fn is_closed(&self) -> bool {
        *self.state.borrow() == State::Closed
    }

    /// Closes the connection and waits briefly for the close to go out.
    pub async fn close(&self) {
        if self.commands.send(Command::Close).await.is_ok() {
            let mut state = self.state.clone();
            /* expected */
            let _ = tokio::time::timeout(CLOSE_WAIT, state.wait_for(|s| *s == State::Closed)).await;
        }
    }

    pub async fn opened(&self) -> Result<(), ChannelError> {
        let mut state = self.state.clone();
        let wait = state.wait_for(|s| *s != State::Connecting);
        match tokio::time::timeout(OPEN_WAIT, wait).await {
            Ok(Ok(s)) if *s == State::Open => Ok(()),
            Ok(_) => Err(ChannelError::Closed),
            Err(_) => Err(ChannelError::Timeout),
        }
    }
}
