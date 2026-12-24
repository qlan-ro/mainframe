//! Changes that did not come over ACP: the desktop's REST controls, an MCP
//! client, a model catalog refresh or the CLI reporting the mode it actually
//! runs in. Each connection watches the daemon events for the sessions
//! active on it and refreshes their options when a config field moves.

use std::collections::HashMap;
use std::sync::{Arc, Weak};

use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::{Chat, ResolvedTuning, SessionTuning};
use mainframe_types::events::DaemonEvent;
use mainframe_types::settings::{ExecutionMode, PermissionMode};
use tokio::sync::broadcast::error::RecvError;
use tokio::task::JoinHandle;

use super::super::facade_conn::FacadeConnection;
use super::feed::refresh;
use crate::ctx::AppCtx;

/// Stops the watcher when the connection's socket loop ends.
pub(crate) struct ConfigWatch(JoinHandle<()>);

impl Drop for ConfigWatch {
    fn drop(&mut self) {
        self.0.abort();
    }
}

/// The chat and session state a session's options are built from.
#[derive(PartialEq)]
struct Fingerprint {
    adapter_id: String,
    model: Option<String>,
    mode: Option<ExecutionMode>,
    effective: Option<PermissionMode>,
    plan: Option<bool>,
    tuning: SessionTuning,
    session_effort: Option<Option<EffortLevel>>,
    running: Option<ResolvedTuning>,
}

impl Fingerprint {
    fn of(chat: Chat, running: Option<ResolvedTuning>) -> Self {
        Self {
            adapter_id: chat.adapter_id,
            model: chat.model,
            mode: chat.permission_mode,
            effective: chat.effective_permission_mode,
            plan: chat.plan_mode,
            tuning: chat.tuning,
            session_effort: chat.session_effort,
            running,
        }
    }
}

pub(crate) fn spawn_watch(ctx: &Arc<AppCtx>, connection: &Arc<FacadeConnection>) -> ConfigWatch {
    let events = ctx.core.broadcast.subscribe();
    let task = watch(Arc::clone(ctx), Arc::downgrade(connection), events);
    ConfigWatch(tokio::spawn(task))
}

async fn watch(
    ctx: Arc<AppCtx>,
    connection: Weak<FacadeConnection>,
    mut events: tokio::sync::broadcast::Receiver<DaemonEvent>,
) {
    let mut seen = HashMap::new();
    loop {
        let event = events.recv().await;
        let Some(connection) = connection.upgrade() else {
            return;
        };
        let chats = match event {
            Ok(DaemonEvent::ChatUpdated { chat, .. }) => vec![chat.id],
            Ok(DaemonEvent::AdapterModelsUpdated { adapter_id, .. })
                if adapter_id == connection.profile =>
            {
                seen.clear();
                connection.active_chats()
            }
            Err(RecvError::Lagged(_)) => {
                seen.clear();
                connection.active_chats()
            }
            Err(RecvError::Closed) => return,
            Ok(_) => continue,
        };
        for chat_id in chats {
            if moved(&ctx, &connection, &mut seen, &chat_id) {
                refresh(&ctx, &chat_id).await;
            }
        }
    }
}

/// Whether the chat's config fields changed since this watcher last looked.
fn moved(
    ctx: &AppCtx,
    connection: &FacadeConnection,
    seen: &mut HashMap<String, Fingerprint>,
    chat_id: &str,
) -> bool {
    let chat = connection
        .is_active(chat_id)
        .then(|| ctx.chat.chat_manager.get_chat(chat_id))
        .flatten();
    let Some(chat) = chat else {
        seen.remove(chat_id);
        return false;
    };
    let print = Fingerprint::of(chat, ctx.chat.chat_manager.running_tuning(chat_id));
    if seen.get(chat_id) == Some(&print) {
        return false;
    }
    seen.insert(chat_id.to_string(), print);
    true
}
