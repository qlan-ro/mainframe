//! Archives the sessions agents started once they were left alone for a week and nothing in them
//! is open. Nobody is told: they only leave the list.

use std::collections::HashSet;
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, TimeDelta, Utc};
use mainframe_db::started_sessions;
use mainframe_orchestration::errors::PortError;
use mainframe_orchestration::ports::SessionArchive as _;
use mainframe_types::time::to_iso8601;

use crate::ctx::AppCtx;
use crate::orchestration_deps::FinishedSessions;

const FIRST_PASS: Duration = Duration::from_secs(10 * 60);
const BETWEEN_PASSES: Duration = Duration::from_secs(6 * 60 * 60);
/// A first pass may find months of sessions, so each leaves the daemon room for other work.
const BETWEEN_SESSIONS: Duration = Duration::from_secs(1);

pub(crate) fn spawn(ctx: &Arc<AppCtx>) {
    let ctx = Arc::downgrade(ctx);
    tokio::spawn(async move {
        tokio::time::sleep(FIRST_PASS).await;
        loop {
            let Some(ctx) = ctx.upgrade() else { return };
            let chats = Arc::clone(&ctx.chat.chat_manager);
            let (db, path) = (ctx.core.db.clone(), ctx.core.resolved_path.clone());
            let sessions = FinishedSessions::new(chats, db, path);
            archive_untouched(&ctx, &sessions, Utc::now(), BETWEEN_SESSIONS).await;
            drop(ctx);
            tokio::time::sleep(BETWEEN_PASSES).await;
        }
    });
}

/// Archives what was left alone for the week before `now`, pausing for `pause` after each.
pub(crate) async fn archive_untouched(
    ctx: &AppCtx,
    sessions: &FinishedSessions,
    now: DateTime<Utc>,
    pause: Duration,
) {
    let cutoff = to_iso8601(now - TimeDelta::days(7));
    let (mut looked_at, mut archived) = (HashSet::new(), 0_usize);
    while let Some(chat_id) = next_untouched(ctx, &cutoff, &looked_at).await {
        if archive(ctx, sessions, &chat_id).await {
            archived += 1;
        }
        looked_at.insert(chat_id);
        tokio::time::sleep(pause).await;
    }
    if archived > 0 {
        tracing::info!(archived, "archived sessions left alone for a week");
    }
}

/// Asked again for each one, as a long pass outlives what it read at its start.
async fn next_untouched(ctx: &AppCtx, cutoff: &str, looked_at: &HashSet<String>) -> Option<String> {
    let cutoff = cutoff.to_owned();
    let untouched = ctx
        .core
        .db
        .call(move |db| started_sessions::untouched_since(db.connection(), &cutoff));
    match untouched.await {
        Ok(untouched) => untouched.into_iter().find(|id| !looked_at.contains(id)),
        Err(error) => {
            tracing::warn!(%error, "could not list the sessions left alone for a week");
            None
        }
    }
}

async fn archive(ctx: &AppCtx, sessions: &FinishedSessions, chat_id: &str) -> bool {
    if ctx.chat.chat_manager.is_on_screen(chat_id) {
        return false;
    }
    match sessions.archive_finished(chat_id).await {
        Ok(()) => return true,
        Err(PortError::Public(why)) => {
            tracing::debug!(chat_id, reason = why.message, "session left in the list");
        }
        Err(PortError::Internal(error)) => {
            tracing::warn!(chat_id, error, "could not archive a session left alone");
        }
    }
    false
}
