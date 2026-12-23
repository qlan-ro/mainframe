//! Ends a Live session over its sideband WebSocket. OpenAI documents the
//! `hangup` endpoint for SIP calls only, and the sideband for WebRTC as well.
//! Written from the documentation: no real session has confirmed it yet.

use futures_util::{SinkExt as _, StreamExt as _};
use reqwest::header::{
    CONNECTION, SEC_WEBSOCKET_ACCEPT, SEC_WEBSOCKET_KEY, SEC_WEBSOCKET_VERSION, UPGRADE,
};
use reqwest::{RequestBuilder, StatusCode};
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::client::generate_key;
use tokio_tungstenite::tungstenite::handshake::derive_accept_key;
use tokio_tungstenite::tungstenite::protocol::Role;

use super::error::VoiceError;
use super::provider::{refused, transport};
use super::wire;

/// Succeeds only when OpenAI confirmed the end, or knows no such session.
pub(super) async fn end_session(attach: RequestBuilder) -> Result<(), VoiceError> {
    let key = generate_key();
    let response = attach
        .header(CONNECTION, "Upgrade")
        .header(UPGRADE, "websocket")
        .header(SEC_WEBSOCKET_VERSION, "13")
        .header(SEC_WEBSOCKET_KEY, &key)
        .send()
        .await
        .map_err(transport)?;
    match response.status() {
        StatusCode::SWITCHING_PROTOCOLS => {}
        // A session still being set up answers 503, so this one is over.
        StatusCode::NOT_FOUND => return Ok(()),
        _ => return Err(refused(response).await),
    }
    let accepted = response.headers().get(SEC_WEBSOCKET_ACCEPT);
    if accepted
        .is_none_or(|accept| accept.as_bytes() != derive_accept_key(key.as_bytes()).as_bytes())
    {
        return Err(VoiceError::ProviderUnavailable);
    }
    let upgraded = response.upgrade().await.map_err(transport)?;
    let mut socket = WebSocketStream::from_raw_socket(upgraded, Role::Client, None).await;
    socket
        .send(Message::text(wire::CLOSE_SESSION))
        .await
        .map_err(|_| VoiceError::ProviderUnavailable)?;
    while let Some(Ok(message)) = socket.next().await {
        if message.to_text().is_ok_and(wire::is_session_closed) {
            return Ok(());
        }
    }
    Err(VoiceError::ProviderUnavailable)
}
