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
//! not a shell counts as an agent. `task_notification` carries no
//! `task_type`, so a task's kind is kept by id from its start (or a task list)
//! to its notification.
//!
//! So the CLI is quiet when its last state is `idle`, no agent is live, and no
//! agent notification is newer than that `idle`. Such a notification holds
//! until a fresh `idle`, which the CLI emits only once the follow-up turn (if
//! any) has ended; no timer releases it. A CLI that never emits session states
//! falls back to `result` as the turn end and a turn start as the end of a
//! short settle window. That fallback assumes the follow-up turn's `init`
//! arrives within [`FALLBACK_SETTLE`] of the later of the notification and the
//! turn end (observed 10-80 ms); a later start can meet a queued prompt, and
//! only the final check at write time narrows that gap.
//!
//! The final check runs in the stdin writer, under the tracker's lock, and
//! the line's first nonblocking write is attempted inside it (`admit_line`).
//! It sees every event stdout has delivered, not a turn the CLI started whose
//! events are still in the pipe. A pipe with no room releases the lock and
//! checks again once there is room; the rest of a line the pipe took only in
//! part goes out once the CLI reads again. A strict guarantee would need the
//! CLI to admit the prompt itself.
use std::collections::HashSet;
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
    turn_running: bool,
    /// Turns started on this process: what an interrupt's fallback targets.
    turns: u64,
    /// A prompt went to stdin and no turn has started or ended since.
    prompt_pending: bool,
    /// Live background agents.
    agents: HashSet<String>,
    /// Shell tasks by id, from the type their start or a task list carried.
    /// The CLI's `task_notification` omits `task_type`, so this is what keeps
    /// a shell's end from reading as an agent's.
    shells: HashSet<String>,
    /// The newest agent `task_notification` not yet followed by a turn or
    /// `idle`.
    notified_at: Option<Instant>,
    /// As `notified_at`, for a notification of any task kind: a shell's end
    /// starts a follow-up turn too, and the work is not done until it ends.
    work_notified_at: Option<Instant>,
    /// When the last turn ended.
    ended_at: Option<Instant>,
}

impl Quiescence {
    pub(crate) fn turn_quiescence(&self) -> InputQuiescence {
        if self.turn_running {
            InputQuiescence::Busy
        } else {
            InputQuiescence::Quiet
        }
    }

    pub(crate) fn prompt_written(&mut self) {
        self.prompt_pending = true;
    }

    /// The turn an interrupt sent now would stop: the running one, else the
    /// one a written prompt is starting.
    pub(crate) fn interrupt_target(&self) -> Option<u64> {
        if self.turn_running {
            Some(self.turns)
        } else {
            self.prompt_pending.then_some(self.turns + 1)
        }
    }

    pub(crate) fn is_running(&self, turn: u64) -> bool {
        self.turn_running && self.turns == turn
    }

    pub(crate) fn status(&self, now: Instant) -> InputQuiescence {
        if self.busy || !self.agents.is_empty() {
            return InputQuiescence::Busy;
        }
        self.settled_since(self.notified_at, now)
    }

    /// [`Self::status`], also busy while a shell task runs or the follow-up
    /// turn its notification starts has not ended: whether all the work the
    /// CLI started is over, not only what holds a queued prompt.
    pub(crate) fn work_status(&self, now: Instant) -> InputQuiescence {
        if self.busy || !self.agents.is_empty() || !self.shells.is_empty() {
            return InputQuiescence::Busy;
        }
        self.settled_since(self.work_notified_at, now)
    }

    /// Quiet unless a notification at `notified` may still start its
    /// follow-up turn.
    fn settled_since(&self, notified: Option<Instant>, now: Instant) -> InputQuiescence {
        let Some(notified) = notified else {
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
                } else {
                    self.shells.insert(id.to_owned());
                }
                false
            }
            (Some("system"), Some("task_notification")) => {
                let id = task_id(event);
                let status = event.get("status").and_then(Value::as_str);
                let shell = self.shells.remove(id);
                let agent = self.agents.remove(id) || (!shell && holds_queue(event));
                tracing::info!(
                    task_id = id,
                    status,
                    agent,
                    "provider background task settled"
                );
                if agent {
                    self.notified_at = Some(now);
                }
                self.work_notified_at = Some(now);
                true
            }
            (Some("system"), Some("background_tasks_changed")) => self.replace_tasks(event),
            (Some("result"), _) if !is_subagent(event) => {
                tracing::info!(subtype, "provider turn ended");
                self.turn_running = false;
                self.prompt_pending = false;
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
        self.turn_running = false;
        self.notified_at = None;
        self.work_notified_at = None;
        self.ended_at = Some(now);
        true
    }

    /// `background_tasks_changed` carries the whole live list.
    fn replace_tasks(&mut self, event: &Value) -> bool {
        let Some(tasks) = event.get("tasks").and_then(Value::as_array) else {
            return false;
        };
        let ids = |shell: bool| {
            tasks
                .iter()
                .filter(move |t| holds_queue(t) != shell)
                .filter_map(|t| t.get("task_id").and_then(Value::as_str))
        };
        // Kept until the task's notification, which may come after this list
        // dropped it.
        self.shells.extend(ids(true).map(str::to_owned));
        self.agents = ids(false)
            .filter(|id| !self.shells.contains(*id))
            .map(str::to_owned)
            .collect();
        self.agents.is_empty()
    }

    fn turn_started(&mut self, signal: &str) {
        if !self.busy {
            tracing::info!(signal, "provider turn started");
        }
        if !self.turn_running {
            self.turns += 1;
            self.prompt_pending = false;
        }
        self.busy = true;
        self.turn_running = true;
        // This turn carries any notification that came before it.
        self.notified_at = None;
        self.work_notified_at = None;
    }
}

fn task_id(event: &Value) -> &str {
    event
        .get("task_id")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

/// Whether a task holds a queued prompt: anything but a shell task. A task
/// without a type holds, the safe side for an unknown kind, unless its id is
/// already known as a shell.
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

#[path = "quiescence_write.rs"]
mod write;
pub(crate) use write::admit_line;

#[cfg(test)]
#[path = "quiescence_tests.rs"]
mod tests;
