//! Computing a chat's list and sending it. One lock per chat covers both, so
//! a list computed before a change never reaches a client after the list
//! computed from it, and a setup reply's list cannot miss a change that lands
//! before the session goes active.

use std::hash::{DefaultHasher, Hash as _, Hasher as _};
use std::sync::Arc;
use std::time::Duration;

use mainframe_acp::rpc;
use mainframe_types::acp::commands::{AvailableCommand, available_commands_update_params};
use mainframe_types::acp::jsonrpc::{JsonRpcOutcome, JsonRpcResponse};
use mainframe_types::chat::Chat;
use mainframe_types::skill::Skill;
use mainframe_types::sync::LockExt as _;
use serde_json::Value;
use tokio::sync::OwnedMutexGuard;

use super::catalog::{ChatScope, commands, entries, skill_key};
use super::skills::{ScanClaim, SkillKey};
use super::{Sent, watch};
use crate::ctx::AppCtx;

const SCAN_LIMIT: Duration = Duration::from_secs(30);

/// Held until a setup reply carrying the chat's list is out.
pub(crate) struct CommandsGuard {
    _lock: OwnedMutexGuard<()>,
}

/// The list a `session/new` or `session/resume` reply carries. Take it
/// before the session goes active. Skills not scanned yet follow in an
/// update once a scan finds them.
pub(crate) async fn setup_commands(
    ctx: &Arc<AppCtx>,
    chat_id: &str,
) -> (Vec<AvailableCommand>, CommandsGuard) {
    watch::ensure(ctx);
    let lock = ctx.chat.commands.locks.acquire(chat_id).await;
    let list = match ctx.chat.chat_manager.get_chat(chat_id) {
        Some(chat) => current(ctx, &chat).await,
        None => commands(entries(ctx, "", None, &[])),
    };
    (list, CommandsGuard { _lock: lock })
}

/// [`setup_commands`] put into a `session/resume` reply, unless it failed.
pub(crate) async fn setup_reply(
    ctx: &Arc<AppCtx>,
    chat_id: &str,
    reply: &mut JsonRpcResponse,
) -> CommandsGuard {
    let (list, guard) = setup_commands(ctx, chat_id).await;
    if let JsonRpcOutcome::Result { result } = &mut reply.outcome {
        inject(result, &list);
    }
    guard
}

pub(crate) fn inject(result: &mut Value, list: &[AvailableCommand]) {
    if let Some(result) = result.as_object_mut()
        && let Ok(list) = serde_json::to_value(list)
    {
        result.insert("availableCommands".into(), list);
    }
}

/// Recompute the chat's list and send it where the session is active, if
/// it changed. A chat no connection holds active stops being tracked.
pub(super) async fn refresh(ctx: &Arc<AppCtx>, chat_id: &str) {
    let _lock = ctx.chat.commands.locks.acquire(chat_id).await;
    if ctx.chat.facade_hub.active_connections(chat_id).is_empty() {
        ctx.chat.commands.sent.lock_recover().remove(chat_id);
        return;
    }
    if let Some(chat) = ctx.chat.chat_manager.get_chat(chat_id) {
        current(ctx, &chat).await;
    }
}

/// The chat's list now, recorded as the one every active connection holds.
/// Connections already active get it when it differs from the last sent.
async fn current(ctx: &Arc<AppCtx>, chat: &Chat) -> Vec<AvailableCommand> {
    let key = skill_key(ctx, chat).await;
    let skills: Arc<[Skill]> = key.as_ref().map_or_else(Arc::default, |key| {
        let (skills, claim) = ctx.chat.commands.skills.read(key);
        if let Some(claim) = claim {
            scan(ctx, key.clone(), claim);
        }
        skills
    });
    let provider = ctx.chat.chat_manager.get_provider_commands(&chat.id);
    let list = commands(entries(ctx, &chat.adapter_id, provider.as_deref(), &skills));
    let sent = Sent {
        print: fingerprint(&list),
        key,
        scope: ChatScope::of(chat),
    };
    let previous = ctx
        .chat
        .commands
        .sent
        .lock_recover()
        .insert(chat.id.clone(), sent.clone());
    if previous.is_none_or(|previous| previous.print != sent.print) {
        publish(ctx, &chat.id, &list);
    }
    list
}

fn publish(ctx: &AppCtx, chat_id: &str, list: &[AvailableCommand]) {
    let note = rpc::notification(
        "session/update",
        available_commands_update_params(chat_id, list),
    );
    for connection in ctx.chat.facade_hub.active_connections(chat_id) {
        connection.send_json(&note);
    }
}

fn fingerprint(list: &[AvailableCommand]) -> u64 {
    let mut hasher = DefaultHasher::new();
    serde_json::to_string(list)
        .unwrap_or_default()
        .hash(&mut hasher);
    hasher.finish()
}

/// Scan `key` in the background until no edit has made another scan due,
/// refreshing the chats that read it whenever the set changes.
pub(super) fn scan(ctx: &Arc<AppCtx>, key: SkillKey, claim: ScanClaim) {
    let ctx = Arc::clone(ctx);
    tokio::spawn(async move {
        let mut claim = Some(claim);
        while let Some(current) = claim {
            let found = list_skills(&ctx, &key).await;
            let (changed, next) = ctx.chat.commands.skills.finish(&key, current, found);
            if changed {
                for chat_id in ctx.chat.commands.readers(&key) {
                    refresh(&ctx, &chat_id).await;
                }
            }
            claim = next;
        }
    });
}

/// The skills at `key`, once its first scan has finished or run out of time.
pub(super) async fn scanned_skills(ctx: &Arc<AppCtx>, key: &SkillKey) -> Arc<[Skill]> {
    let cache = &ctx.chat.commands.skills;
    let first_scan = async {
        loop {
            let finished = cache.next_finish();
            if let Some(skills) = cache.peek(key) {
                break skills;
            }
            if let (_, Some(claim)) = cache.read(key) {
                scan(ctx, key.clone(), claim);
            }
            finished.await;
        }
    };
    tokio::time::timeout(SCAN_LIMIT, first_scan)
        .await
        .unwrap_or_default()
}

async fn list_skills(ctx: &AppCtx, key: &SkillKey) -> Option<Vec<Skill>> {
    let Some(provider) = ctx
        .core
        .adapter_registry
        .get(&key.adapter_id)
        .and_then(|adapter| adapter.skills())
    else {
        return Some(Vec::new());
    };
    match tokio::time::timeout(SCAN_LIMIT, provider.list_skills(key.cwd.clone())).await {
        Ok(Ok(skills)) => Some(skills),
        Ok(Err(error)) => {
            tracing::warn!(adapter_id = %key.adapter_id, %error, "skill scan for slash commands failed");
            None
        }
        Err(_) => {
            tracing::warn!(adapter_id = %key.adapter_id, "skill scan for slash commands timed out");
            None
        }
    }
}
