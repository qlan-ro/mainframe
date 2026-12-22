//! The HTML document a chat's agent is writing right now (`mainframe_chat::live_html`),
//! served as a page that keeps loading until the agent stops writing it.

use std::convert::Infallible;

use axum::Json;
use axum::body::{Body, Bytes};
use futures_util::stream;
use mainframe_chat::live_html::LiveHtmlText;
use mainframe_types::ids::is_safe_identifier;
use serde_json::{Value, json};
use tokio::sync::watch;

use super::*;

/// What a preview ticket names instead of a stored preview's id.
const LIVE: &str = "live";

/// Whether HTML files render by themselves, and what the agent is writing.
pub(super) async fn status(
    State(ctx): State<Arc<AppCtx>>,
    Path(chat_id): Path<String>,
) -> Json<Value> {
    let live = ctx.chat.chat_manager.live_html();
    let current = live
        .current(&chat_id)
        .map(|info| json!({ "toolCallId": info.tool_call_id, "title": info.title }));
    Json(json!({
        "success": true,
        "data": { "enabled": live.is_enabled(), "live": current },
    }))
}

pub(super) async fn mint_ticket(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, call_id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    if !is_safe_identifier(&chat_id) || !is_tool_call_id(&call_id) {
        return Err(ApiError::BadRequest("Invalid id".into()));
    }
    follow(&ctx, &chat_id, &call_id)?;
    ticket_response(tickets::issue(chat_id, call_id, LIVE.into()))
}

pub(super) async fn document(
    State(ctx): State<Arc<AppCtx>>,
    Query(query): Query<DocumentQuery>,
) -> Result<Response, ApiError> {
    let (chat_id, call_id) = query
        .ticket
        .and_then(|token| tickets::redeem(&token, LIVE))
        .ok_or_else(not_found)?;
    let text = follow(&ctx, &chat_id, &call_id)?;
    Ok(document_response(Body::from_stream(stream::unfold(
        Following::new(text),
        next_chunk,
    ))))
}

fn follow(
    ctx: &AppCtx,
    chat_id: &str,
    call_id: &str,
) -> Result<watch::Receiver<LiveHtmlText>, ApiError> {
    let live = ctx.chat.chat_manager.live_html();
    live.follow(chat_id, call_id).ok_or_else(not_found)
}

struct Following {
    text: watch::Receiver<LiveHtmlText>,
    sent: usize,
    opened: bool,
}

impl Following {
    fn new(text: watch::Receiver<LiveHtmlText>) -> Self {
        Self {
            text,
            sent: 0,
            opened: false,
        }
    }

    /// What was written since the last chunk, and whether that was the end.
    fn unsent(&mut self) -> (Bytes, bool) {
        let text = self.text.borrow_and_update();
        let chunk = Bytes::copy_from_slice(&text.html.as_bytes()[self.sent..]);
        self.sent = text.html.len();
        (chunk, text.finished)
    }
}

async fn next_chunk(mut page: Following) -> Option<(Result<Bytes, Infallible>, Following)> {
    if !std::mem::replace(&mut page.opened, true) {
        return Some((Ok(Bytes::from_static(HEAD.as_bytes())), page));
    }
    loop {
        let (chunk, finished) = page.unsent();
        if !chunk.is_empty() {
            return Some((Ok(chunk), page));
        }
        if finished || page.text.changed().await.is_err() {
            return None;
        }
    }
}
