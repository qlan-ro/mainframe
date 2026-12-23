use super::frame::{self, Frame};
use crate::ctx::AppCtx;
use mainframe_db::branch_sources::Source;

pub(super) enum Health {
    Live(Option<Frame>),
    End(Ending),
    Retry,
}

/// Why the worker ends a share.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Ending {
    /// The session is no longer shared or can't be.
    Stopped,
    /// The session holds another conversation than the reviewed one.
    HistoryChanged,
}

impl Ending {
    /// As the worker stores it and Cloud takes it.
    pub(super) fn reason(self) -> Option<&'static str> {
        match self {
            Self::Stopped => None,
            Self::HistoryChanged => Some("history_changed"),
        }
    }
}

/// When the chat last changed and its title, as last read.
pub(super) type Seen = Option<(String, Option<String>)>;

/// Reloads history only when the chat changed since `seen`, unless a viewer needs the frame.
pub(super) async fn inspect(ctx: &AppCtx, source: &Source, seen: &mut Seen, full: bool) -> Health {
    let manager = &ctx.chat.chat_manager;
    let chat = match manager.try_get_chat(&source.chat_id) {
        Ok(Some(chat)) => chat,
        Ok(None) => return Health::End(Ending::Stopped),
        Err(_) => return Health::Retry,
    };
    if !frame::shareable(&chat) {
        return Health::End(Ending::Stopped);
    }
    let now = Some((chat.updated_at.clone(), chat.title.clone()));
    if !full && *seen == now {
        return Health::Live(None);
    }
    let messages = if full {
        manager.try_get_live_messages(&source.chat_id).await
    } else {
        manager.try_get_messages(&source.chat_id, false).await
    };
    let Ok(messages) = messages else {
        return Health::Retry;
    };
    let working = manager.is_chat_working(&source.chat_id);
    let Ok(current) = frame::assemble(&chat, &messages, working) else {
        return Health::Retry;
    };
    if current.is_empty() {
        return Health::Retry;
    }
    match current.fits() {
        Err(_) => return Health::Retry,
        Ok(false) => return Health::End(Ending::Stopped),
        Ok(true) if !current.reviewed(source) => return Health::End(Ending::HistoryChanged),
        Ok(true) => {}
    }
    *seen = now;
    Health::Live(Some(current))
}
