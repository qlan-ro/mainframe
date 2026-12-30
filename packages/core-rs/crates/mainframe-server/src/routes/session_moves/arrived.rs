//! The last step of a move between the owner's own workers. The device that
//! opened the chat there says so here, and the original leaves every list.

use super::*;
use crate::routes::body::RequestJson;
use axum::extract::Path;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Arrived {
    move_id: String,
    fingerprint: String,
    chat_id: String,
}

pub(super) async fn arrived(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<Arrived>,
) -> Result<Response, ApiError> {
    let Arrived {
        move_id,
        fingerprint,
        chat_id,
    } = body.0?;
    let safe = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-');
    if chat_id.is_empty() || chat_id.len() > 128 || !chat_id.bytes().all(safe) {
        return Err(invalid("Invalid session reference."));
    }
    let chat = id.clone();
    let recorded = ctx.core.db.call(move |db| {
        let receipt = (move_id.as_str(), fingerprint.as_str());
        mainframe_db::session_moves::arrive(db.connection(), &chat, receipt, &chat_id)
    });
    if !recorded.await? {
        return Err(conflict("This session didn’t move that way."));
    }
    ctx.chat.chat_manager.announce_move(&id);
    Ok(ok(serde_json::json!({ "ok": true })))
}
