//! Ends a member's work once their access to the bot has. A run and the schedules its agent set go
//! on without their ticket, and nothing tells this worker that the owner removed them or the bot,
//! so it asks.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, Once};
use std::time::Duration;

use futures_util::{StreamExt as _, stream};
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

/// How many members are asked about at the same time, so that a slow Cloud delays all of them once.
const AT_ONCE: usize = 8;

/// What Cloud answers questions about each member with, by membership. Kept in memory only: a
/// restart of this worker ends every run and schedule too.
#[derive(Default)]
pub(super) struct Receipts {
    held: Mutex<HashMap<String, String>>,
    missing: Once,
}

impl Receipts {
    pub(super) fn keep(&self, membership_id: &str, receipt: Option<String>) {
        let Some(receipt) = receipt.filter(|receipt| !receipt.trim().is_empty()) else {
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

/// The turn each chat of a removed bot may still finish, by the time it started.
type LastTurns = Mutex<HashMap<String, i64>>;

pub(super) fn watch(ctx: &Arc<AppCtx>, gate: Arc<Gate>) {
    let ctx = Arc::downgrade(ctx);
    tokio::spawn(async move {
        let last_turns = LastTurns::default();
        loop {
            tokio::time::sleep(EVERY).await;
            let Some(ctx) = ctx.upgrade() else { return };
            end_outsiders_work(&ctx, &gate, &last_turns).await;
        }
    });
}

/// The chats that still have a provider session, by the member who started them.
async fn at_work(ctx: &AppCtx, bot: String) -> BTreeMap<String, Vec<String>> {
    let list = ctx
        .core
        .db
        .call(move |db| shared_bots::bound_chats(db.connection(), &bot));
    let bound = list.await.unwrap_or_else(|error| {
        tracing::warn!(%error, "listing a shared bot's conversations failed");
        Vec::new()
    });
    let mut chats: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (member, chat_id) in bound {
        if ctx.chat.chat_manager.is_chat_running(&chat_id) {
            chats.entry(member).or_default().push(chat_id);
        }
    }
    chats
}

async fn end_outsiders_work(ctx: &AppCtx, gate: &Gate, last_turns: &LastTurns) {
    let members = at_work(ctx, gate.bot_id().to_owned()).await;
    stream::iter(members)
        .for_each_concurrent(AT_ONCE, |(member, chats)| async move {
            let Some(standing) = gate.standing(&member).await else {
                return;
            };
            for chat_id in chats {
                let goes_on = standing.active
                    && (!standing.removed || in_last_turn(ctx, last_turns, &chat_id));
                if !goes_on {
                    end(ctx, &chat_id).await;
                }
            }
        })
        .await;
}

/// A schedule can start turns back to back, so the first turn seen after the removal is the last.
fn in_last_turn(ctx: &AppCtx, last_turns: &LastTurns, chat_id: &str) -> bool {
    let manager = &ctx.chat.chat_manager;
    if !manager.is_chat_working(chat_id) {
        return false;
    }
    manager.turn_started_at_ms(chat_id).is_none_or(|started| {
        let mut turns = last_turns.lock_recover();
        *turns.entry(chat_id.to_owned()).or_insert(started) == started
    })
}

async fn end(ctx: &AppCtx, chat_id: &str) {
    match ctx.chat.chat_manager.end_session(chat_id).await {
        Ok(()) => tracing::info!(chat_id, "ended work that a shared bot may no longer do"),
        Err(error) => {
            tracing::warn!(chat_id, %error, "a shared bot still has work running that should end");
        }
    }
}
