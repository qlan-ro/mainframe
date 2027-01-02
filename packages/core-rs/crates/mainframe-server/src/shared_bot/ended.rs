//! Ends a member's work once their access to the bot has. A run and the schedules its agent set go
//! on without their ticket, and nothing tells this worker that the owner removed them, so it asks.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, Once};
use std::time::Duration;

use mainframe_db::shared_bots;
use mainframe_types::sync::LockExt as _;

use super::access::Gate;
use crate::ctx::AppCtx;

/// A schedule fires on whole minutes, so a turn it still starts is stopped early.
const EVERY: Duration = if cfg!(test) {
    Duration::from_millis(50)
} else {
    Duration::from_secs(30)
};

/// What Cloud answers questions about each member with, by membership. Kept in memory only: a
/// restart of this worker ends every run and schedule too.
#[derive(Default)]
pub(super) struct Receipts {
    held: Mutex<HashMap<String, String>>,
    missing: Once,
}

impl Receipts {
    pub(super) fn keep(&self, membership_id: &str, receipt: Option<String>) {
        let Some(receipt) = receipt else {
            self.missing.call_once(|| {
                tracing::warn!("this Cloud doesn't say when a member's access ends; their runs and schedules go on");
            });
            return;
        };
        let mut held = self.held.lock_recover();
        held.insert(membership_id.to_owned(), receipt);
    }

    pub(super) fn of(&self, membership_id: &str) -> Option<String> {
        self.held.lock_recover().get(membership_id).cloned()
    }
}

pub(super) fn watch(ctx: &Arc<AppCtx>, gate: Arc<Gate>) {
    let ctx = Arc::downgrade(ctx);
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(EVERY).await;
            let Some(ctx) = ctx.upgrade() else { return };
            end_outsiders_work(&ctx, &gate).await;
        }
    });
}

/// The chats that still have a provider session, by the member who started them.
async fn at_work(ctx: &AppCtx, bot: String) -> BTreeMap<String, Vec<String>> {
    let list = ctx
        .core
        .db
        .call(move |db| shared_bots::sessions(db.connection(), &bot));
    let sessions = list.await.unwrap_or_else(|error| {
        tracing::warn!(%error, "listing a shared bot's conversations failed");
        Vec::new()
    });
    let mut chats: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (session, chat_id) in sessions {
        if ctx.chat.chat_manager.is_chat_running(&chat_id) {
            chats
                .entry(session.membership_id)
                .or_default()
                .push(chat_id);
        }
    }
    chats
}

async fn end_outsiders_work(ctx: &AppCtx, gate: &Gate) {
    for (member, chats) in at_work(ctx, gate.bot_id().to_owned()).await {
        if !gate.has_ended(&member).await {
            continue;
        }
        for chat_id in chats {
            match ctx.chat.chat_manager.end_session(&chat_id).await {
                Ok(()) => tracing::info!(chat_id, "ended the work of a member without access"),
                Err(error) => {
                    tracing::warn!(chat_id, %error, "a member without access still has work running");
                }
            }
        }
    }
}
