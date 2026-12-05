//! Every provider transcript a composed chat uses, read strictly: unlike the
//! display compose, which shows what loads and marks the rest, a session that
//! cannot be read fails the whole read. What looks for one input (a steer's
//! receipt) must never take an unreadable transcript for one without it.

use mainframe_adapter_api::AdapterError;
use mainframe_types::chat::ChatMessage;
use mainframe_types::segment::SegmentLayout;

use super::compose::{native_cwd, native_session, natives_in_use};
use crate::chat_manager::ChatManagerDeps;

/// Each native session's raw transcript, concatenated in first-use order.
/// A native session with no provider id has nothing recorded yet.
pub(crate) async fn every_native_history(
    deps: &dyn ChatManagerDeps,
    chat_id: &str,
    layout: &SegmentLayout,
) -> Result<Vec<ChatMessage>, AdapterError> {
    let unreadable = |why: &str| AdapterError::Message(format!("chat {chat_id}: {why}"));
    let chat = deps
        .chats_get(chat_id)
        .map_err(|error| unreadable(&error.to_string()))?
        .ok_or_else(|| unreadable("no chat row"))?;
    let cwd = native_cwd(deps, &chat).ok_or_else(|| unreadable("no working directory"))?;
    let mut messages = Vec::new();
    for native in natives_in_use(layout) {
        if native.native_session_id.is_none() {
            continue;
        }
        let session = native_session(deps, &chat, &cwd, native, None)
            .ok_or_else(|| unreadable(&format!("no {} session to read", native.adapter_id)))?;
        messages.extend(session.load_history().await?);
    }
    Ok(messages)
}
