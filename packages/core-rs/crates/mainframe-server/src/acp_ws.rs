//! `/acp/{adapter-profile}` — the ACP v2 chat-facade WS upgrade.
//! Self-authenticates like `/` and `/lsp/:projectId/:language`; the profile
//! segment must name a registered adapter. This module is only the axum
//! socket shell: inbound frames route through `dispatch::handle_inbound`
//! (prompt/cancel/resume/gate answers over the live `ChatManager`), outbound
//! frames arrive from the `FacadeHub` — the `ChatSurface` observer attached
//! at boot — via the per-connection channel, and two tickers drive the
//! heartbeat and the throttle flush.

mod dispatch;
pub(crate) use dispatch::delete_run_chat;
pub(crate) mod facade_conn;
mod hub;
mod ports;
mod prompts;
pub(crate) mod session_commands;
mod session_config;
mod turn_end;

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use mainframe_acp::{DaemonInfo, heartbeat_notification};
use serde::Deserialize;

pub use hub::{FACADE_THROTTLE_INTERVAL_MS, FacadeHub, spawn_background_bridge};
pub(crate) use prompts::keyed_message_id;
pub use prompts::{PromptDesk, PromptPort};
pub use session_commands::SessionCommands;

use crate::ctx::AppCtx;
use crate::websocket::{SocketAccess, authenticate_ws_upgrade};
use facade_conn::FacadeConnection;

/// `?token=` on the upgrade URL, matching the other self-authenticating WS
/// routes.
#[derive(Debug, Deserialize)]
pub(crate) struct AcpWsQuery {
    token: Option<String>,
}

pub(crate) async fn acp_ws_handler(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(profile): Path<String>,
    Query(query): Query<AcpWsQuery>,
    headers: HeaderMap,
    upgrade: WebSocketUpgrade,
) -> Response {
    let access = match authenticate_ws_upgrade(&ctx, &peer, &headers, query.token).await {
        Ok(access) => access,
        Err(response) => return response,
    };
    // Checked after auth so an unauthenticated caller cannot probe which
    // adapter ids are registered.
    if ctx.core.adapter_registry.get(&profile).is_none() {
        return (StatusCode::NOT_FOUND, "Unknown adapter profile").into_response();
    }

    let ctx = Arc::clone(&ctx);
    upgrade.on_upgrade(move |socket| handle_acp_socket(socket, ctx, profile, access))
}

/// A periodic tick with its first (immediate) firing already consumed, so
/// the caller's loop sees one tick per configured cadence, not an extra one
/// at connect time — `connection.ready`'s WS twin already marks connect.
async fn periodic(interval_ms: u64) -> tokio::time::Interval {
    let mut ticker = tokio::time::interval(Duration::from_millis(interval_ms.max(1)));
    ticker.tick().await;
    ticker
}

/// One inbound WS message. Returns whether the socket loop should break.
async fn handle_incoming(
    incoming: Option<Result<Message, axum::Error>>,
    daemon: &DaemonInfo,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
    socket: &mut WebSocket,
) -> bool {
    match incoming {
        Some(Ok(Message::Text(text))) => {
            let reply = dispatch::handle_inbound(text.as_str(), daemon, ctx, connection).await;
            // Written before the next outbound drain, so a reply can never
            // trail frames its own request caused.
            match reply {
                Some(reply) => socket.send(Message::Text(reply.into())).await.is_err(),
                None => false,
            }
        }
        Some(Ok(Message::Close(_))) | None => true,
        Some(Ok(_)) => false, // binary / ping / pong — ignored (axum auto-pongs)
        Some(Err(_)) => true,
    }
}

/// One hub-pushed outbound frame. Returns whether the socket loop should
/// break.
///
/// Binary history frames queued before this text frame go out first, so the
/// frames of a history response precede the response itself on the wire.
async fn handle_outbound(
    frame: Option<String>,
    binary: &mut Option<tokio::sync::mpsc::UnboundedReceiver<Vec<u8>>>,
    socket: &mut WebSocket,
) -> bool {
    let Some(payload) = frame else {
        return true;
    };
    if let Some(queue) = binary {
        while let Ok(frame) = queue.try_recv() {
            if socket.send(Message::Binary(frame.into())).await.is_err() {
                return true;
            }
        }
    }
    socket.send(Message::Text(payload.into())).await.is_err()
}

/// The next binary history frame, or never when the channel is gone.
async fn recv_binary(
    binary: &mut Option<tokio::sync::mpsc::UnboundedReceiver<Vec<u8>>>,
) -> Option<Vec<u8>> {
    match binary {
        Some(receiver) => match receiver.recv().await {
            Some(frame) => Some(frame),
            None => std::future::pending().await,
        },
        None => std::future::pending().await,
    }
}

/// One binary history frame. Returns whether the socket loop should break.
async fn handle_binary(frame: Option<Vec<u8>>, socket: &mut WebSocket) -> bool {
    match frame {
        Some(payload) => socket.send(Message::Binary(payload.into())).await.is_err(),
        None => false,
    }
}

/// One heartbeat tick. Returns whether the socket loop should break.
async fn handle_heartbeat_tick(sequence: u64, socket: &mut WebSocket) -> bool {
    let note = heartbeat_notification(sequence);
    let Ok(payload) = serde_json::to_string(&note) else {
        return false;
    };
    socket.send(Message::Text(payload.into())).await.is_err()
}

/// Register a connection on the hub, told whether the profile's provider
/// reports its background work.
fn register(
    ctx: &AppCtx,
    profile: String,
) -> (
    String,
    Arc<FacadeConnection>,
    tokio::sync::mpsc::UnboundedReceiver<String>,
) {
    let reports_background = ctx
        .core
        .adapter_registry
        .get(&profile)
        .is_some_and(|adapter| adapter.reports_background_work());
    let registered = ctx.chat.facade_hub.register(profile);
    if reports_background {
        registered.1.report_background();
    }
    registered
}

/// Drive one accepted facade connection: register it on the hub, then
/// `select!` between inbound frames, hub-pushed outbound frames, the
/// heartbeat ticker, and the throttle flush tick until either side closes or
/// its device is removed.
async fn handle_acp_socket(
    mut socket: WebSocket,
    ctx: Arc<AppCtx>,
    profile: String,
    mut access: SocketAccess,
) {
    let (client_id, connection, mut outbound) = register(&ctx, profile);
    let mut binary = connection.take_binary_frames();
    let _config_watch = session_config::spawn_watch(&ctx, &connection);

    let daemon = DaemonInfo {
        version: ctx.core.version.clone(),
        heartbeat_interval_ms: ctx.chat.facade_heartbeat_interval_ms,
        scratch_root: Some(
            ctx.core
                .data_dir
                .join("scratch")
                .to_string_lossy()
                .into_owned(),
        ),
    };
    let mut heartbeat = periodic(ctx.chat.facade_heartbeat_interval_ms).await;
    heartbeat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut flush = periodic(FACADE_THROTTLE_INTERVAL_MS as u64).await;
    let mut sequence: u64 = 0;

    loop {
        let should_break = tokio::select! {
            () = access.revoked() => true,
            incoming = socket.recv() => {
                handle_incoming(incoming, &daemon, &ctx, &connection, &mut socket).await
            }
            frame = outbound.recv() => handle_outbound(frame, &mut binary, &mut socket).await,
            frame = recv_binary(&mut binary) => handle_binary(frame, &mut socket).await,
            _ = heartbeat.tick(), if connection.is_heartbeat_opted_in() => {
                sequence += 1;
                handle_heartbeat_tick(sequence, &mut socket).await
            }
            _ = flush.tick() => {
                ctx.chat.facade_hub.flush_connection(&connection);
                false
            }
        };
        if should_break {
            break;
        }
    }

    crate::chat_viewers::close_facade(&ctx, &client_id, &connection);
    ctx.chat.prompts.connection_closed(&connection);
}
