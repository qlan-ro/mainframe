//! Parent readiness plus child work: when a queued prompt may start a Codex
//! turn of its own.
//!
//! The parent's `turn/completed` ends its turn, but a sub-agent thread it
//! spawned can still be working. The parent turn's end closes the child's card
//! and activity row (`collab_card`, `collab_activity`), so this keeps its own
//! account of busy children from each child's `turn/started`/`turn/completed`
//! and `thread/status/changed` (`active` vs `idle`/`notLoaded`/`systemError`,
//! app-server protocol v2), and `thread/closed`. A child can start before the
//! parent's item that names it opens its card; until then its thread is
//! unknown, so its latest lifecycle state is kept by thread id and applied
//! when the card opens (`adopt`). That record is bounded; once it overflowed,
//! a child adopted without a record counts as busy and the session asks the
//! server for its status (`thread/read`'s `thread.status`), which settles it.
//! Queue starts its prompt with
//! `turn/start` only once the parent has no turn and no child is busy; Steer
//! keeps using `turn/steer` regardless.
use std::sync::Arc;

use mainframe_adapter_api::SessionSink;
use mainframe_adapter_api::adapter::InputQuiescence;
use serde_json::Value;

use crate::event_mapper::{Owner, resolve_owner};
use crate::session_state::CodexSessionState;

impl CodexSessionState {
    pub(crate) fn input_quiescence(&self) -> InputQuiescence {
        if self.current_turn_id.is_some() || !self.busy_children.is_empty() {
            InputQuiescence::Busy
        } else {
            InputQuiescence::Quiet
        }
    }
}

/// Tracks child work and turn boundaries; wakes a held queue when the last
/// busy child settles while the parent is idle.
pub(crate) fn observe(
    method: &str,
    params: &Value,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    let thread = params.get("threadId").and_then(Value::as_str);
    let turn_id = params.pointer("/turn/id").and_then(Value::as_str);
    let child = match resolve_owner(thread, state) {
        Owner::Child(tid) => Some(tid),
        Owner::Parent => None,
        Owner::Unknown => {
            if let (Some(thread), Some(busy)) = (thread, lifecycle(method, params)) {
                remember_unowned(thread, busy, state);
            }
            return;
        }
    };
    let is_child = child.is_some();
    match method {
        "turn/started" => {
            tracing::info!(
                thread_id = thread,
                turn_id,
                is_child,
                "provider turn started"
            );
        }
        "turn/completed" => {
            let status = params.pointer("/turn/status").and_then(Value::as_str);
            tracing::info!(
                thread_id = thread,
                turn_id,
                is_child,
                status,
                "provider turn ended"
            );
        }
        _ => {}
    }
    let (Some(child), Some(busy)) = (child, lifecycle(method, params)) else {
        return;
    };
    if busy {
        state.busy_children.insert(child);
        return;
    }
    if state.busy_children.remove(&child) {
        tracing::info!(thread_id = child, "provider child work settled");
        if state.input_quiescence() == InputQuiescence::Quiet {
            sink.on_quiescent();
        }
    }
}

/// Whether a lifecycle notification leaves its thread working.
fn lifecycle(method: &str, params: &Value) -> Option<bool> {
    match method {
        "turn/started" => Some(true),
        "turn/completed" | "thread/closed" => Some(false),
        "thread/status/changed" => {
            Some(params.pointer("/status/type").and_then(Value::as_str) == Some("active"))
        }
        _ => None,
    }
}

/// Bounds the threads remembered before their card opens.
const UNOWNED_LIMIT: usize = 64;

fn remember_unowned(thread: &str, busy: bool, state: &mut CodexSessionState) {
    if !busy {
        state.unowned_busy_threads.remove(thread);
    } else if state.unowned_busy_threads.len() < UNOWNED_LIMIT {
        state.unowned_busy_threads.insert(thread.to_owned());
    } else {
        tracing::info!(thread_id = thread, "unowned thread work not tracked");
        state.unowned_overflowed = true;
    }
}

/// A child's card just opened: count work it started before that.
pub(crate) fn adopt(child: &str, state: &mut CodexSessionState) {
    if state.unowned_busy_threads.remove(child) {
        tracing::info!(thread_id = child, "provider child work adopted");
        state.busy_children.insert(child.to_owned());
    } else if state.unowned_overflowed {
        // Its start may be one the full record dropped: busy until the
        // server says otherwise or the child reports its own end.
        tracing::info!(thread_id = child, "provider child status unknown");
        state.busy_children.insert(child.to_owned());
        state.children_to_reconcile.push(child.to_owned());
    }
}

/// The server's answer for a child adopted without a record: settles it
/// unless the thread is still active. Lifecycle events that arrived meanwhile
/// already updated it, and the answer comes after them on the same stream.
pub(crate) fn reconcile(
    child: &str,
    status: Option<&str>,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    tracing::info!(thread_id = child, status, "provider child status read");
    if status == Some("active") || !state.busy_children.remove(child) {
        return;
    }
    tracing::info!(thread_id = child, "provider child work settled");
    if state.input_quiescence() == InputQuiescence::Quiet {
        sink.on_quiescent();
    }
}

/// Asks the server for each child `adopt` could not account for. A failed
/// read leaves the child busy; the chat's bounded hold recovery covers it.
pub(crate) fn reconcile_status(
    children: Vec<String>,
    client: Arc<crate::jsonrpc::JsonRpcClient>,
    state: Arc<std::sync::Mutex<CodexSessionState>>,
    sink: Arc<dyn SessionSink>,
) {
    use mainframe_types::sync::LockExt as _;
    for child in children {
        let (client, state, sink) = (client.clone(), state.clone(), sink.clone());
        tokio::spawn(async move {
            let params = serde_json::json!({"threadId": child, "includeTurns": false});
            match client.request("thread/read", Some(params)).await {
                Ok(result) => {
                    let status = result
                        .pointer("/thread/status/type")
                        .and_then(Value::as_str);
                    reconcile(&child, status, &sink, &mut state.lock_recover());
                }
                Err(error) => {
                    tracing::warn!(thread_id = child, %error, "provider child status unread");
                }
            }
        });
    }
}

#[cfg(test)]
#[path = "child_work_tests.rs"]
mod tests;
