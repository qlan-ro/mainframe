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
//! when the card opens (`adopt`). Queue starts its prompt with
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
        tracing::debug!(thread_id = thread, "unowned thread work not tracked");
    }
}

/// A child's card just opened: count work it started before that.
pub(crate) fn adopt(child: &str, state: &mut CodexSessionState) {
    if state.unowned_busy_threads.remove(child) {
        tracing::info!(thread_id = child, "provider child work adopted");
        state.busy_children.insert(child.to_owned());
    }
}

#[cfg(test)]
#[path = "child_work_tests.rs"]
mod tests;
