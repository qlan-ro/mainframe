//! When the Claude CLI is quiet enough for a queued prompt to start a turn of
//! its own.
//!
//! A `result` is not that signal. Background tasks (`run_in_background` bash,
//! background agents) outlive it, and each `task_notification` makes the CLI
//! start a follow-up turn by itself (fresh `system:init`, then a second
//! `result`). A prompt written while that turn runs is folded into it at the
//! next tool boundary, which reads as steering. Live traces against CLI
//! 2.1.318 (see `.agents/skills/claude-protocol-debugger/cli-binary-internals.md`)
//! showed:
//!
//! - With `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1` the CLI emits
//!   `system:session_state_changed`. `idle` follows a turn's `result` only when
//!   nothing is queued: a notification that arrived during a turn suppresses
//!   it until the follow-up turn it caused has ended. It does not wait for a
//!   running background bash task.
//! - `system:background_tasks_changed` carries the complete live task list;
//!   `task_started` and `task_notification` bracket each task.
//! - A notification reaches stdout 10-80 ms before the follow-up turn's
//!   `running`/`init`, so "no live tasks and the last state was idle" is briefly
//!   true while a turn is about to start.
//!
//! Only background agents (and the sub-agents and workflows they run) hold
//! the queue. Shell tasks (`local_bash`: `run_in_background` commands, dev
//! servers, watchers) do not, so a queued prompt goes out once the turn and
//! its agents are done even while a server keeps running. A task type that is
//! not a shell counts as an agent.
//!
//! So the CLI is quiet when its last state is `idle`, no agent is live, and no
//! agent notification is newer than that `idle`. Such a notification holds
//! until a fresh `idle`, which the CLI emits only once the follow-up turn (if
//! any) has ended; no timer releases it. A CLI that never emits session states
//! falls back to `result` as the turn end and a turn start as the end of a
//! short settle window. That fallback assumes the follow-up turn's `init`
//! arrives within [`FALLBACK_SETTLE`] of the later of the notification and the
//! turn end (observed 10-80 ms); a later start can meet a queued prompt, and
//! only the chat's recheck at write time narrows that gap.
use std::collections::HashSet;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use mainframe_adapter_api::SessionSink;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use crate::session::ClaudeSession;

/// How long an agent notification may wait for its follow-up turn on a CLI
/// without session states, where `init` is the only sign of that turn.
const FALLBACK_SETTLE: Duration = Duration::from_secs(2);

#[derive(Debug, Default)]
pub(crate) struct Quiescence {
    /// The CLI reports `session_state_changed`.
    state_events: bool,
    /// A turn is starting or running.
    busy: bool,
    /// Live background agents. Shell tasks are not tracked: they never hold.
    agents: HashSet<String>,
    /// The newest agent `task_notification` not yet followed by a turn or
    /// `idle`.
    notified_at: Option<Instant>,
    /// When the last turn ended.
    ended_at: Option<Instant>,
}

impl Quiescence {
    pub(crate) fn status(&self, now: Instant) -> InputQuiescence {
        if self.busy || !self.agents.is_empty() {
            return InputQuiescence::Busy;
        }
        let Some(notified) = self.notified_at else {
            return InputQuiescence::Quiet;
        };
        if self.state_events {
            // Only a fresh `idle` says the follow-up turn is over.
            return InputQuiescence::Busy;
        }
        let from = self.ended_at.map_or(notified, |ended| ended.max(notified));
        let left = (from + FALLBACK_SETTLE).saturating_duration_since(now);
        if left.is_zero() {
            InputQuiescence::Quiet
        } else {
            InputQuiescence::Settling(left)
        }
    }

    /// Applies one stdout event. Returns whether work may have settled, so the
    /// caller should wake a held queue.
    pub(crate) fn observe(&mut self, event: &Value, now: Instant) -> bool {
        let subtype = event.get("subtype").and_then(Value::as_str);
        match (event.get("type").and_then(Value::as_str), subtype) {
            (Some("system"), Some("init")) => {
                self.turn_started("init");
                false
            }
            (Some("system"), Some("session_state_changed")) => {
                self.state_changed(event.get("state").and_then(Value::as_str), now)
            }
            (Some("system"), Some("task_started")) => {
                let id = task_id(event);
                let agent = holds_queue(event);
                tracing::info!(task_id = id, agent, "provider background task started");
                if agent {
                    self.agents.insert(id.to_owned());
                }
                false
            }
            (Some("system"), Some("task_notification")) => {
                let id = task_id(event);
                let status = event.get("status").and_then(Value::as_str);
                let agent = self.agents.remove(id) || holds_queue(event);
                tracing::info!(
                    task_id = id,
                    status,
                    agent,
                    "provider background task settled"
                );
                if agent {
                    self.notified_at = Some(now);
                }
                true
            }
            (Some("system"), Some("background_tasks_changed")) => self.replace_tasks(event),
            (Some("result"), _) if !is_subagent(event) => {
                tracing::info!(subtype, "provider turn ended");
                if !self.state_events {
                    self.busy = false;
                }
                self.ended_at = Some(now);
                true
            }
            _ => false,
        }
    }

    fn state_changed(&mut self, state: Option<&str>, now: Instant) -> bool {
        self.state_events = true;
        if state != Some("idle") {
            self.turn_started(state.unwrap_or_default());
            return false;
        }
        tracing::info!("provider idle");
        self.busy = false;
        self.notified_at = None;
        self.ended_at = Some(now);
        true
    }

    /// `background_tasks_changed` carries the whole live list.
    fn replace_tasks(&mut self, event: &Value) -> bool {
        let Some(tasks) = event.get("tasks").and_then(Value::as_array) else {
            return false;
        };
        self.agents = tasks
            .iter()
            .filter(|t| holds_queue(t))
            .filter_map(|t| t.get("task_id").and_then(Value::as_str))
            .map(str::to_owned)
            .collect();
        self.agents.is_empty()
    }

    fn turn_started(&mut self, signal: &str) {
        if !self.busy {
            tracing::info!(signal, "provider turn started");
        }
        self.busy = true;
        // This turn carries any notification that came before it.
        self.notified_at = None;
    }
}

fn task_id(event: &Value) -> &str {
    event
        .get("task_id")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

/// Whether a task holds a queued prompt: anything but a shell task. A task
/// without a type holds, the safe side for an unknown kind.
fn holds_queue(task: &Value) -> bool {
    task.get("task_type")
        .and_then(Value::as_str)
        .is_none_or(|kind| !(kind.contains("bash") || kind.contains("shell")))
}

fn is_subagent(event: &Value) -> bool {
    event
        .get("parent_tool_use_id")
        .and_then(Value::as_str)
        .is_some_and(|id| !id.is_empty())
}

/// Tracks `event` and wakes the chat's held queue once the CLI may be quiet.
pub(crate) fn observe(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    let now = Instant::now();
    let mut tracker = session.quiescence.lock_recover();
    if tracker.observe(event, now) && tracker.status(now) != InputQuiescence::Busy {
        drop(tracker);
        sink.on_quiescent();
    }
}

/// The stdin writer's filter: a queued prompt's line passes its write check,
/// which gets the CLI's quiescence as of now (an autonomous turn may have
/// started since the queue released it). Other lines always pass.
pub(crate) fn admit_line(
    guards: &crate::session::QueuedWriteGuards,
    quiescence: &Mutex<Quiescence>,
    line: &[u8],
) -> bool {
    let mut pending = guards.lock_recover();
    if pending.is_empty() {
        return true;
    }
    let check = serde_json::from_slice::<Value>(line)
        .ok()
        .and_then(|payload| pending.remove(payload.get("uuid")?.as_str()?));
    drop(pending);
    check.is_none_or(|check| check(quiescence.lock_recover().status(Instant::now())))
}

#[cfg(test)]
#[path = "quiescence_tests.rs"]
mod tests;
