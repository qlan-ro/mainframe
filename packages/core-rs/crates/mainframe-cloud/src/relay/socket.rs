use super::{Relay, missing};
use crate::{ApiError, CloudStore};
use axum::{
    extract::{
        State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, header},
    response::Response,
};
use std::sync::Weak;
use tokio::{
    sync::oneshot::Receiver,
    time::{Duration, Instant, interval, timeout},
};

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
    id: String,
    worker: Receiver<WebSocket>,
    viewer: Receiver<WebSocket>,
    cancel: Receiver<()>,
) {
    let run = async {
        if let Ok(Ok((mut a, mut b))) = timeout(Duration::from_secs(15), async {
            tokio::try_join!(worker, viewer)
        })
        .await
        {
            forward(&mut a, &mut b).await;
        }
    };
    tokio::select! {biased; _=cancel=>{}, _=run=>{}}
    if let Some(relay) = relay.upgrade()
        && let Ok(mut links) = relay.lock()
    {
        links.remove(&id);
    }
}

async fn send(socket: &mut WebSocket, msg: Message) -> bool {
    matches!(
        timeout(Duration::from_secs(10), socket.send(msg)).await,
        Ok(Ok(()))
    )
}

async fn forward(a: &mut WebSocket, b: &mut WebSocket) {
    let mut heartbeat = interval(Duration::from_secs(5));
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
        match item {
            Some(Ok(Message::Binary(bytes))) if bytes.len() >= 16 => {
                data = Instant::now();
                let target = if side == 0 { &mut *b } else { &mut *a };
                if !send(target, Message::Binary(bytes)).await {
                    break;
                }
            }
            Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
            _ => break,
        }
    }
}
