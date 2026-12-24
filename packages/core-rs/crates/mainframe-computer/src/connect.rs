//! Keeps one connection to the helper while Computer Use is switched on.

use std::sync::Arc;

use mainframe_types::computer::ComputerPermission;
use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt as _};
use tokio::net::UnixStream;
use tokio::sync::mpsc;
use tokio::time::timeout;

use crate::frame::{FrameError, MAX_FRAME, MAX_REQUEST_FRAME, read_frame, write_frame};
use crate::link::Link;
use crate::peer;
use crate::protocol::{FromHelper, PROTOCOL_VERSION, ToHelper};
use crate::service::ComputerUse;

pub(crate) async fn run(computer: Arc<ComputerUse>) {
    loop {
        let on = computer.enabled().await;
        if on && let Some((stream, missing)) = connect(&computer).await {
            serve(&computer, stream, missing).await;
        }
        tokio::select! {
            () = computer.changed() => {}
            () = tokio::time::sleep(computer.timing().retry), if on => {}
        }
    }
}

async fn connect(computer: &ComputerUse) -> Option<(UnixStream, Vec<ComputerPermission>)> {
    let config = computer.config();
    let mut stream = match peer::connect(&config.socket, config.peer.as_ref()).await {
        Ok(stream) => stream,
        Err(error) => {
            tracing::debug!(%error, "no computer helper");
            return None;
        }
    };
    match timeout(config.timing.handshake, greet(computer, &mut stream)).await {
        Ok(Ok(Greeting::Fits(missing))) => Some((stream, missing)),
        Ok(Ok(Greeting::OtherVersion(protocol))) => {
            computer.incompatible(protocol);
            None
        }
        Ok(Err(error)) => {
            tracing::warn!(%error, "the computer helper's greeting failed");
            None
        }
        Err(_) => {
            tracing::warn!("the computer helper didn't greet in time");
            None
        }
    }
}

enum Greeting {
    Fits(Vec<ComputerPermission>),
    OtherVersion(u32),
}

/// Both sides say which version they speak; any difference ends the connection.
async fn greet(computer: &ComputerUse, stream: &mut UnixStream) -> Result<Greeting, FrameError> {
    let config = computer.config();
    let switch_id = computer.switch_id().await.map_err(std::io::Error::other)?;
    let hello = ToHelper::Hello {
        protocol: PROTOCOL_VERSION,
        daemon_version: config.daemon_version.clone(),
        switch_id,
    };
    write_frame(stream, &hello, MAX_REQUEST_FRAME).await?;
    match read_frame(stream, MAX_FRAME).await? {
        FromHelper::Hello {
            protocol: PROTOCOL_VERSION,
            missing_permissions,
            ..
        } => Ok(Greeting::Fits(missing_permissions)),
        FromHelper::Hello { protocol, .. } => Ok(Greeting::OtherVersion(protocol)),
        _ => Err(FrameError::Malformed),
    }
}

/// Runs the connection until either side ends it. Every grant goes with it.
async fn serve(computer: &ComputerUse, stream: UnixStream, missing: Vec<ComputerPermission>) {
    let (reader, writer) = stream.into_split();
    let (link, queue) = Link::new();
    computer.connected(Arc::clone(&link), missing);
    if !computer.enabled().await {
        // Switched off while the two were greeting each other.
        return computer.disconnected(&link);
    }
    tracing::info!("computer helper connected");
    let end = tokio::select! {
        end = receive(computer, &link, reader) => end,
        end = transmit(computer, &link, writer, queue) => end,
    };
    match end {
        Ok(()) => tracing::info!("computer helper connection closed"),
        Err(error) => tracing::warn!(%error, "computer helper connection lost"),
    }
    computer.disconnected(&link);
}

async fn receive(
    computer: &ComputerUse,
    link: &Link,
    mut reader: impl AsyncRead + Unpin,
) -> Result<(), FrameError> {
    loop {
        let message = timeout(
            computer.timing().silence,
            read_frame(&mut reader, MAX_FRAME),
        )
        .await
        .map_err(|_| FrameError::Io(std::io::ErrorKind::TimedOut.into()))??;
        match FromHelper::reply_to(&message) {
            Some(id) => link.deliver(id, message),
            None => match message {
                FromHelper::Switch { state } => computer.on_switch(state).await,
                event => computer.on_event(event),
            },
        }
    }
}

async fn transmit(
    computer: &ComputerUse,
    link: &Link,
    mut writer: impl AsyncWrite + Unpin,
    mut queue: mpsc::Receiver<ToHelper>,
) -> Result<(), FrameError> {
    let mut beat = tokio::time::interval(computer.timing().heartbeat);
    beat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        let message = tokio::select! {
            biased;
            _ = beat.tick() => ToHelper::Ping { chat_id: computer.active_chat() },
            message = queue.recv() => match message {
                Some(message) => message,
                None => break,
            },
            // After the queue, so a goodbye still goes out.
            () = link.closed.cancelled() => break,
        };
        let write = write_frame(&mut writer, &message, MAX_REQUEST_FRAME);
        timeout(computer.timing().silence, write)
            .await
            .map_err(|_| FrameError::Io(std::io::ErrorKind::TimedOut.into()))??;
    }
    writer.shutdown().await?;
    Ok(())
}
