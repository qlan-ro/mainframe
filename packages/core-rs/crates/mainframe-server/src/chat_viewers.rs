//! The daemon's answer to "is anyone viewing this chat?" for the idle history
//! release (`mainframe_chat::chat_viewers`): a facade session on it (the desktop
//! attaches only the chat on screen, a workspace tab or a task row; mobile
//! attaches what it shows), an event-socket subscription to it, or a blocking
//! orchestration wait on it.

use std::sync::Arc;

use std::collections::HashSet;
use std::sync::Mutex;

use mainframe_acp::revision_log::RevisionLog;
use mainframe_chat::chat_viewers::ChatViewers;
use mainframe_types::acp::extensions::RevisionCursor;
use mainframe_types::sync::LockExt as _;

use crate::FacadeHub;
use crate::acp_ws::facade_conn::FacadeConnection;
use crate::ctx::AppCtx;
use crate::websocket::WsClients;

pub(crate) struct DaemonChatViewers {
    hub: Arc<FacadeHub>,
    ws_clients: WsClients,
}

impl DaemonChatViewers {
    pub(crate) fn new(hub: Arc<FacadeHub>, ws_clients: WsClients) -> Self {
        Self { hub, ws_clients }
    }
}

impl ChatViewers for DaemonChatViewers {
    fn is_viewed(&self, chat_id: &str) -> bool {
        self.hub.is_viewing(chat_id)
            || self.ws_clients.iter().any(|client| {
                client
                    .value()
                    .subscriptions
                    .lock_recover()
                    .contains(chat_id)
            })
            || mainframe_orchestration::waiter::is_watched(chat_id)
    }
}

/// A client started or stopped showing a chat. The release's idle clock
/// counts it as use, so a view shorter than one scan still restarts the wait.
///
/// Every view starts and ends with this call, made before the viewer state
/// is published or removed: the release reads the chat's activity before its
/// checks and makes its last viewer check under the lock this call takes, so
/// a viewer is either seen there or moved the activity it compares.
pub(crate) fn note_view(ctx: &AppCtx, chat_id: &str) {
    ctx.chat.chat_manager.note_viewing(chat_id);
}

pub(crate) fn subscribe(ctx: &AppCtx, subscriptions: &Mutex<HashSet<String>>, chat_id: &str) {
    note_view(ctx, chat_id);
    subscriptions.lock_recover().insert(chat_id.to_owned());
}

pub(crate) fn unsubscribe(ctx: &AppCtx, subscriptions: &Mutex<HashSet<String>>, chat_id: &str) {
    note_view(ctx, chat_id);
    subscriptions.lock_recover().remove(chat_id);
}

/// A `session/new` attaches the connection to the chat it created.
pub(crate) fn attach_facade(ctx: &AppCtx, connection: &FacadeConnection, chat_id: &str) {
    note_view(ctx, chat_id);
    ctx.chat.facade_hub.attach(connection, chat_id);
}

/// A `session/resume` claims its chat before it reads the snapshot.
pub(crate) fn begin_facade_resume(
    ctx: &AppCtx,
    connection: &FacadeConnection,
    chat_id: &str,
) -> Option<(Arc<Mutex<RevisionLog>>, RevisionCursor)> {
    note_view(ctx, chat_id);
    ctx.chat.facade_hub.begin_resume(connection, chat_id)
}

/// A `session_detach`: the connection stops showing the chat.
pub(crate) fn detach_facade(ctx: &AppCtx, connection: &FacadeConnection, chat_id: &str) {
    note_view(ctx, chat_id);
    connection.forget_chat(chat_id);
}

/// A `session/close`: the connection stops showing the chat, unless a
/// resume queued behind the close shows it again.
pub(crate) fn close_facade_session(ctx: &AppCtx, connection: &FacadeConnection, chat_id: &str) {
    note_view(ctx, chat_id);
    connection.forget_closed_chat(chat_id);
}

/// An event socket closed: it stops showing every chat it subscribed to.
pub(crate) fn forget_client(ctx: &AppCtx, client_id: &str) {
    let chats: Vec<String> = ctx
        .infra
        .ws_clients
        .get(client_id)
        .map(|handle| {
            handle
                .subscriptions
                .lock_recover()
                .iter()
                .cloned()
                .collect()
        })
        .unwrap_or_default();
    for chat_id in &chats {
        note_view(ctx, chat_id);
    }
    ctx.infra.ws_clients.remove(client_id);
}

/// A facade connection closed: it stops showing every chat it attached to.
pub(crate) fn close_facade(ctx: &AppCtx, client_id: &str, connection: &FacadeConnection) {
    for chat_id in connection.attached_chats() {
        note_view(ctx, &chat_id);
    }
    ctx.chat.facade_hub.unregister(client_id);
}

#[cfg(test)]
#[path = "chat_viewers_tests.rs"]
pub(crate) mod tests;
