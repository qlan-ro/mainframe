//! Changes that did not come through a setup: the runtime reporting other
//! commands, a new session starting, or a chat moving to another adapter,
//! project or directory. One watcher per daemon refreshes the chats the
//! facade tracks.

use std::sync::{Arc, Weak};

use mainframe_types::events::DaemonEvent;
use mainframe_types::sync::LockExt as _;
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::RecvError;

use super::catalog::ChatScope;
use super::feed::refresh;
use crate::ctx::AppCtx;

pub(super) fn ensure(ctx: &Arc<AppCtx>) {
    if ctx.chat.commands.watching.set(()).is_err() {
        return;
    }
    let events = ctx.core.broadcast.subscribe();
    let changed = ctx.chat.facade_hub.subscribe_commands_changed();
    tokio::spawn(watch(Arc::downgrade(ctx), events, changed));
}

async fn watch(
    ctx: Weak<AppCtx>,
    mut events: Receiver<DaemonEvent>,
    mut changed: Receiver<String>,
) {
    loop {
        let chats = tokio::select! {
            event = events.recv() => match event {
                Ok(DaemonEvent::ChatUpdated { chat, .. }) => {
                    let Some(ctx) = ctx.upgrade() else { return };
                    Some(moved(&ctx, &chat).into_iter().collect())
                }
                // A new session has not reported the old one's catalog.
                Ok(DaemonEvent::ProcessStarted { chat_id, .. }) => Some(vec![chat_id]),
                Ok(_) => continue,
                Err(RecvError::Lagged(_)) => None,
                Err(RecvError::Closed) => return,
            },
            chat = changed.recv() => match chat {
                Ok(chat_id) => Some(vec![chat_id]),
                Err(RecvError::Lagged(_)) => None,
                Err(RecvError::Closed) => return,
            },
        };
        let Some(ctx) = ctx.upgrade() else { return };
        let chats = chats.unwrap_or_else(|| ctx.chat.commands.tracked());
        for chat_id in chats {
            refresh(&ctx, &chat_id).await;
        }
    }
}

/// The chat, when its list depends on fields that changed since it was sent.
fn moved(ctx: &AppCtx, chat: &mainframe_types::chat::Chat) -> Option<String> {
    let sent = ctx.chat.commands.sent.lock_recover();
    sent.get(&chat.id)
        .is_some_and(|sent| sent.scope != ChatScope::of(chat))
        .then(|| chat.id.clone())
}
