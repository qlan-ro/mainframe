use super::{Relay, meter::Meter, missing};
use crate::{ApiError, CloudStore};
use axum::{
    extract::{
        State,
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade, close_code::AWAY},
    },
    http::{HeaderMap, header},
    response::Response,
};
use mainframe_branch_channel::{Kind, UNVERIFIED};
use std::sync::Weak;
use tokio::{
    sync::{
        oneshot::{Receiver, error::RecvError},
        watch,
    },
    time::{Duration, Instant, interval_at, sleep, timeout},
};

const HEARTBEAT: Duration = Duration::from_secs(5);

pub(crate) async fn upgrade(
    State(store): State<CloudStore>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Result<Response, ApiError> {
    let ticket = headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .filter(|s| s.len() == 43)
        .ok_or_else(missing)?
        .to_owned();
    let relay = store.relay.clone();
    let admission = store.transact(move |tx| relay.claim(tx, &ticket)).await?;
    Ok(ws
        .max_message_size(33 * 1024)
        .max_frame_size(33 * 1024)
        .read_buffer_size(8192)
        .write_buffer_size(0)
        .max_write_buffer_size(34 * 1024)
        .on_upgrade(move |socket| async move {
            drop(admission.send(socket));
        }))
}

pub(super) async fn pair(
    relay: Weak<Relay>,
    kind: Kind,
    id: String,
    mut worker: Receiver<WebSocket>,
    mut viewer: Receiver<WebSocket>,
    cancel: Receiver<()>,
    mut stopping: watch::Receiver<bool>,
) {
    let (mut a, mut b) = (None, None);
    let run = async {
        let both = async {
            tokio::try_join!(admit(&mut worker, &mut a), admit(&mut viewer, &mut b)).is_ok()
        };
        if timeout(Duration::from_secs(15), both).await == Ok(true)
            && let (Some(a), Some(b)) = (&mut a, &mut b)
        {
            forward(a, b, Meter::new(kind)).await;
        }
    };
    let stopped = tokio::select! {
        biased;
        _ = cancel => false,
        _ = stopping.wait_for(|stop| *stop) => true,
        _ = run => false,
    };
    if stopped {
        tokio::join!(leave(a), leave(b));
    }
    if let Some(relay) = relay.upgrade()
        && let Ok(mut links) = relay.lock()
    {
        links.remove(&id);
    }
}

async fn admit(
    from: &mut Receiver<WebSocket>,
    to: &mut Option<WebSocket>,
) -> Result<(), RecvError> {
    *to = Some(from.await?);
    Ok(())
}

async fn leave(socket: Option<WebSocket>) {
    if let Some(mut socket) = socket {
        close(&mut socket, AWAY).await;
    }
}

async fn send(socket: &mut WebSocket, msg: Message) -> bool {
    matches!(
        timeout(Duration::from_secs(10), socket.send(msg)).await,
        Ok(Ok(()))
    )
}

/// Sends the reason, then lets the peer read it before the connection goes away.
async fn close(socket: &mut WebSocket, code: u16) {
    let frame = CloseFrame {
        code,
        reason: "".into(),
    };
    if send(socket, Message::Close(Some(frame))).await {
        let rest = async { while let Some(Ok(_)) = socket.recv().await {} };
        drop(timeout(Duration::from_secs(2), rest).await);
    }
}

async fn forward(a: &mut WebSocket, b: &mut WebSocket, mut meter: Meter) {
    let mut heartbeat = interval_at(Instant::now() + HEARTBEAT, HEARTBEAT);
    let mut last = [Instant::now(); 2];
    let mut data = Instant::now();
    loop {
        let (side, item) = tokio::select! {
            msg=a.recv()=>(0,msg),
            msg=b.recv()=>(1,msg),
            _=heartbeat.tick()=>{
                if last.iter().any(|t|t.elapsed()>Duration::from_secs(20)) || data.elapsed()>Duration::from_secs(30){break}
                if !send(a,Message::Ping(Default::default())).await || !send(b,Message::Ping(Default::default())).await{break}
                continue;
            }
        };
        last[side] = Instant::now();
        let target = if side == 0 { &mut *b } else { &mut *a };
        match item {
            Some(Ok(Message::Binary(bytes))) if bytes.len() >= 16 => {
                let Some(pause) = meter.admit(bytes.len(), Instant::now()) else {
                    break;
                };
                sleep(pause).await;
                data = Instant::now();
                if !send(target, Message::Binary(bytes)).await {
                    break;
                }
            }
            Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
            Some(Ok(Message::Close(Some(frame)))) if frame.code == UNVERIFIED => {
                close(target, UNVERIFIED).await;
                break;
            }
            _ => break,
        }
    }
}
