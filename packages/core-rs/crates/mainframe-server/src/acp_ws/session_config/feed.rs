//! Who has which options. Each connection remembers the list it last
//! received per active session, so a change reaches it once whichever path
//! noticed it first. One lock per chat covers computing a list and sending
//! it: a list computed before a change never reaches a client after the list
//! computed from it, and a setup reply's list cannot miss a change that lands
//! before the session goes active.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use mainframe_acp::rpc;
use mainframe_runtime::sync::KeyedMutex;
use mainframe_types::acp::config::{SessionConfigOption, config_option_update_params};
use mainframe_types::acp::jsonrpc::{JsonRpcOutcome, JsonRpcResponse};
use mainframe_types::sync::LockExt as _;
use serde_json::Value;
use tokio::sync::OwnedMutexGuard;

use super::super::facade_conn::{FacadeConnection, SessionLockWait};
use super::snapshot::{current_options, setup_snapshot};
use crate::ctx::AppCtx;

static CONFIG_LOCKS: LazyLock<KeyedMutex> = LazyLock::new(KeyedMutex::default);

#[derive(Default)]
pub(crate) struct ConfigFeed(Mutex<HashMap<String, Vec<SessionConfigOption>>>);

impl ConfigFeed {
    pub(crate) fn forget(&self, chat_id: &str) {
        self.0.lock_recover().remove(chat_id);
    }

    /// Record `options` as the session's list here; false when it already was.
    fn replace(&self, chat_id: &str, options: &[SessionConfigOption]) -> bool {
        let mut sent = self.0.lock_recover();
        if sent.get(chat_id).is_some_and(|last| last == options) {
            return false;
        }
        sent.insert(chat_id.to_string(), options.to_vec());
        true
    }
}

/// Held until a setup reply carrying the chat's options is out.
pub(crate) struct SetupGuard {
    _lock: OwnedMutexGuard<()>,
}

/// Queue for the chat's config lock on the socket loop, in arrival order.
pub(super) fn queue_lock(chat_id: &str) -> SessionLockWait {
    SessionLockWait::enqueue(CONFIG_LOCKS.get(chat_id))
}

/// The options a `session/new` or `session/resume` reply carries, recorded as
/// this connection's list. Take it before the session goes active. A list
/// that still needs the CLI's defaults is completed by a refresh after the
/// reply, which this lock holds back until then.
pub(crate) async fn setup_options(
    ctx: &Arc<AppCtx>,
    connection: &FacadeConnection,
    chat_id: &str,
) -> (Vec<SessionConfigOption>, SetupGuard) {
    let guard = CONFIG_LOCKS.acquire(chat_id).await;
    let (options, cli_missing) = setup_snapshot(ctx, chat_id).await.unwrap_or_default();
    connection.config_feed().replace(chat_id, &options);
    if cli_missing {
        let (ctx, chat_id) = (Arc::clone(ctx), chat_id.to_string());
        tokio::spawn(async move { refresh(&ctx, &chat_id).await });
    }
    (options, SetupGuard { _lock: guard })
}

/// [`setup_options`] put into a `session/resume` reply, unless it failed.
pub(crate) async fn setup_reply(
    ctx: &Arc<AppCtx>,
    connection: &FacadeConnection,
    chat_id: &str,
    reply: &mut JsonRpcResponse,
) -> SetupGuard {
    let (options, guard) = setup_options(ctx, connection, chat_id).await;
    if let JsonRpcOutcome::Result { result } = &mut reply.outcome {
        inject(result, &options);
    }
    guard
}

/// Put `options` into a setup reply's result.
pub(crate) fn inject(result: &mut Value, options: &[SessionConfigOption]) {
    if let Some(result) = result.as_object_mut()
        && let Ok(options) = serde_json::to_value(options)
    {
        result.insert("configOptions".into(), options);
    }
}

/// Send `options` to every connection where the session is active and whose
/// list differs. The caller holds the chat's config lock.
pub(super) fn publish(ctx: &AppCtx, chat_id: &str, options: &[SessionConfigOption]) {
    let note = rpc::notification(
        "session/update",
        config_option_update_params(chat_id, options),
    );
    for connection in ctx.chat.facade_hub.attached_connections(chat_id) {
        if connection.is_active(chat_id) && connection.config_feed().replace(chat_id, options) {
            connection.send_json(&note);
        }
    }
}

/// Recompute the chat's options and send them where they changed.
pub(super) async fn refresh(ctx: &AppCtx, chat_id: &str) {
    let _guard = CONFIG_LOCKS.acquire(chat_id).await;
    if let Some(options) = current_options(ctx, chat_id).await {
        publish(ctx, chat_id, &options);
    }
}
