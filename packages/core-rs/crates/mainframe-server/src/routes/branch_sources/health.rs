use super::frame::{self, Frame};
use crate::ctx::AppCtx;
use mainframe_db::branch_sources::Source;

pub(super) enum Health {
    Live(Option<Frame>),
    End,
    Retry,
}

/// Reloads history only when the chat changed since `seen`, unless a viewer needs the frame.
pub(super) async fn inspect(
    ctx: &AppCtx,
    source: &Source,
    seen: &mut Option<String>,
    full: bool,
) -> Health {
    let manager = &ctx.chat.chat_manager;
    let chat = match manager.try_get_chat(&source.chat_id) {
        Ok(Some(chat)) => chat,
        Ok(None) => return Health::End,
        Err(_) => return Health::Retry,
    };
    if !frame::shareable(&chat) {
        return Health::End;
    }
    if !full && seen.as_ref() == Some(&chat.updated_at) {
        return Health::Live(None);
    }
    let Ok(messages) = manager.try_get_messages(&source.chat_id, false).await else {
        return Health::Retry;
    };
    let working = manager.is_chat_working(&source.chat_id);
    let Ok(current) = frame::assemble(&chat, &messages, working, Some(&source.title)) else {
        return Health::Retry;
    };
    if current.is_empty() {
        return Health::Retry;
    }
    match current.fits() {
        Err(_) => return Health::Retry,
        Ok(false) => return Health::End,
        Ok(true) if !current.reviewed(source) => return Health::End,
        Ok(true) => {}
    }
    *seen = Some(chat.updated_at);
    Health::Live(Some(current))
}
