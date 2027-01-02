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
//! server for its status (`thread/read`'s `thread.status`). Only a recognised
//! settled status settles it, and only if no lifecycle event for that child
//! arrived after the read was issued (each read carries a generation); an
//! unknown status, a failed read or a timeout leaves it busy, for the chat's
//! bounded hold recovery to cover.
//! Queue starts its prompt with
//! `turn/start` only once the parent has no turn and no child is busy. Steer
//! waits for neither: `turn/steer` into the parent's turn, else `turn/start`,
//! which a busy child does not block (each thread has its own active turn,
//! `core/src/session/turn_input.rs`, source rust-v0.177.1).
use std::sync::Arc;

use mainframe_adapter_api::SessionSink;
use mainframe_adapter_api::adapter::InputQuiescence;
use serde_json::Value;

use crate::event_mapper::{Owner, resolve_owner};
use crate::session_state::CodexSessionState;

impl CodexSessionState {
    pub(crate) fn turn_quiescence(&self) -> InputQuiescence {
        if self.current_turn_id.is_some() || self.turn_start_pending {
            InputQuiescence::Busy
        } else {
            InputQuiescence::Quiet
        }
    }

    pub(crate) fn input_quiescence(&self) -> InputQuiescence {
        if self.current_turn_id.is_some() || !self.busy_children.is_empty() {
            InputQuiescence::Busy
        } else {
            InputQuiescence::Quiet
        }
    }

    /// [`Self::input_quiescence`], also busy while a unified-exec terminal
    /// the session started is still running. Such a terminal outlives the
    /// turn that started it (a background command, a dev server) and does
    /// not hold a queued prompt, but its work is not done.
    pub(crate) fn work_quiescence(&self) -> InputQuiescence {
        if self.live_terminals.is_empty() {
            self.input_quiescence()
        } else {
            InputQuiescence::Busy
        }
    }

    pub(crate) fn works_beside_turn(&self) -> bool {
        !self.live_terminals.is_empty() || !self.busy_children.is_empty()
    }
}

/// Tracks unified-exec terminals: a `commandExecution` item that starts with
/// a PTY `processId` stays live until its `item/completed`, which Codex sends
/// when the process exits (`unified_exec::async_watcher::spawn_exit_watcher`),
/// after the turn that started it if the command outlived that turn.
fn observe_terminal(
    method: &str,
    params: &Value,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    let Some(item) = params.get("item") else {
        return;
    };
    if item.get("type").and_then(Value::as_str) != Some("commandExecution") {
        return;
    }
    let Some(id) = item.get("id").and_then(Value::as_str) else {
        return;
    };
    match method {
        "item/started" => {
            let live = item.get("processId").and_then(Value::as_str).is_some()
                && item.get("status").and_then(Value::as_str) == Some("inProgress");
            if live {
                state.live_terminals.insert(id.to_owned());
            }
        }
        "item/completed" if state.live_terminals.remove(id) => {
            tracing::info!(item_id = id, "provider terminal exited");
            if state.work_quiescence() == InputQuiescence::Quiet {
                sink.on_quiescent();
            }
        }
        _ => {}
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
    observe_terminal(method, params, sink, state);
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
    // A newer lifecycle event supersedes a status read still in flight.
    state.status_reads.remove(&child);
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
        "thread/status/changed" => match params.pointer("/status/type").and_then(Value::as_str) {
            Some("active") => Some(true),
            status if settled(status) => Some(false),
            _ => None,
        },
        _ => None,
    }
}

/// The app-server v2 thread statuses that mean no work is running. Anything
/// else, including a status this build does not know, leaves a child busy.
fn settled(status: Option<&str>) -> bool {
    matches!(status, Some("idle" | "notLoaded" | "systemError"))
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
        state.status_read_seq += 1;
        let generation = state.status_read_seq;
        state.status_reads.insert(child.to_owned(), generation);
        state
            .children_to_reconcile
            .push((child.to_owned(), generation));
    }
}

/// The server's answer to read `generation` for a child adopted without a
/// record. It settles the child only with a recognised settled status, and
/// only while no lifecycle event for that child has arrived since the read
/// went out (such an event already updated it and is newer). A failed read,
/// including a timeout, or an unknown status leaves the child busy.
pub(crate) fn reconcile(
    child: &str,
    generation: u64,
    status: Result<Option<&str>, &str>,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    if state.status_reads.get(child) != Some(&generation) {
        tracing::info!(thread_id = child, "provider child status read superseded");
        return;
    }
    state.status_reads.remove(child);
    let status = match status {
        Ok(status) => status,
        Err(error) => {
            tracing::warn!(thread_id = child, error, "provider child status unread");
            return;
        }
    };
    tracing::info!(thread_id = child, status, "provider child status read");
    if !settled(status) || !state.busy_children.remove(child) {
        return;
    }
    tracing::info!(thread_id = child, "provider child work settled");
    if state.input_quiescence() == InputQuiescence::Quiet {
        sink.on_quiescent();
    }
}

/// Asks the server for each child `adopt` could not account for.
pub(crate) fn reconcile_status(
    children: Vec<(String, u64)>,
    client: Arc<crate::jsonrpc::JsonRpcClient>,
    state: Arc<std::sync::Mutex<CodexSessionState>>,
    sink: Arc<dyn SessionSink>,
) {
    use mainframe_types::sync::LockExt as _;
    for (child, generation) in children {
        let (client, state, sink) = (client.clone(), state.clone(), sink.clone());
        tokio::spawn(async move {
            let params = serde_json::json!({"threadId": child, "includeTurns": false});
            let reply = client
                .request("thread/read", Some(params))
                .await
                .map_err(|error| error.to_string());
            let status = reply
                .as_ref()
                .map(|result| {
                    result
                        .pointer("/thread/status/type")
                        .and_then(Value::as_str)
                })
                .map_err(String::as_str);
            reconcile(&child, generation, status, &sink, &mut state.lock_recover());
        });
    }
}

#[cfg(test)]
#[path = "child_work_tests.rs"]
mod tests;
