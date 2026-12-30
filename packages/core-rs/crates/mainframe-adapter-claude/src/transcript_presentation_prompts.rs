//! What prompts a turn: a person's message, or a background task's
//! notification.
//!
//! The CLI (2.1.358) streams a notification as `system/task_notification`. One
//! that wakes an idle agent has no `user` line; one a running turn takes in is
//! then echoed as a `user` line with `isReplay`, and wakes nothing. Older CLIs
//! send a `user` line for a wake too.

use mainframe_adapter_api::SessionSink;
use mainframe_types::acp::extensions::TurnCompletion;
use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use super::{ClaudePresentation, UserPrompt, text};
use crate::history::history_prompt_groups::ends::{self, NotifiedEnd};
use crate::history::history_prompt_groups::{
    PromptIdentity, continues_prompt, notification_summary,
};

impl ClaudePresentation {
    /// A notification's end on its launching call: a task id resolves through
    /// the CLI's `task_started`, kept for the session's life (the task's own entry
    /// goes when the task ends, which can be before the notification comes).
    fn live_end(&self, end: NotifiedEnd) -> Option<TurnCompletion> {
        end.resolve(|task| self.tasks.get(task).cloned(), &self.work)
    }

    /// A notification's `user` line; `taken_in`: the running turn answers it.
    fn notified(
        &mut self,
        event: &Value,
        summary: Option<String>,
        end: Option<TurnCompletion>,
        taken_in: bool,
    ) {
        let wake = UserPrompt::of_wake(event, summary, end.clone());
        // The system event before it may have told of the same end.
        self.queued.retain(|queued| !queued.tells_of(end.as_ref()));
        let retold = self.epoch.is_none()
            && (self.prompt.as_ref()).is_some_and(|prompt| prompt.tells_of(end.as_ref()));
        if !taken_in && (retold || !self.in_turn()) {
            self.prompt = wake;
            return;
        }
        self.ended.extend(end);
        self.queued.extend(wake.filter(|_| !taken_in));
    }

    /// The turn in progress has no message yet, though one may be streaming.
    fn said_nothing(&self) -> bool {
        (self.epoch.as_ref()).is_none_or(|epoch| epoch.sources.values().all(Vec::is_empty))
    }

    /// The turn is over: a notification that waited wakes the next one.
    pub(super) fn next_wake(&mut self) {
        let silent = self.said_nothing();
        let over = std::mem::replace(&mut self.prompt, self.queued.pop_front());
        if silent {
            self.unanswered.extend(over.and_then(|prompt| prompt.end));
        } else {
            self.unanswered.clear();
        }
    }

    /// A typed prompt's turn runs before the one a waiting notification wakes.
    fn typed_first(&mut self) {
        self.unanswered.clear();
        if self.said_nothing()
            && let Some(wake) = self.prompt.take_if(|prompt| prompt.event.is_some())
        {
            self.queued.push_front(wake);
        }
    }

    /// The CLI is idle, which it says only when nothing waits: no wake is left.
    fn idle(&mut self) {
        self.prompt.take_if(|prompt| prompt.event.is_some());
        self.queued.clear();
    }
}

impl UserPrompt {
    fn of_wake(
        event: &Value,
        summary: Option<String>,
        end: Option<TurnCompletion>,
    ) -> Option<Self> {
        PromptIdentity::from_entry(event, true).map(|identity| Self {
            identity,
            event: summary,
            end,
        })
    }

    fn tells_of(&self, end: Option<&TurnCompletion>) -> bool {
        let call = |end: &TurnCompletion| end.call.clone();
        end.is_some() && self.end.as_ref().map(call) == end.map(call)
    }
}

impl crate::session::ClaudeSession {
    /// A stopped command or workflow wakes nobody; a stopped agent still does.
    pub(crate) fn expect_quiet_stop(&self, task: &str) {
        let mut state = self.state.lock_recover();
        let agent = |id: &str| {
            (state.active_tasks.get(id)).is_some_and(|task| task.task_type == "local_agent")
        };
        if !agent(task) {
            state.presentation.quiet.insert(task.to_string());
        }
    }

    pub(crate) fn stop_refused(&self, task: &str) {
        self.state.lock_recover().presentation.quiet.remove(task);
    }
}

pub(crate) fn observe_system(session: &crate::session::ClaudeSession, event: &Value) {
    let mut state = session.state.lock_recover();
    let task = text(event, "task_id").unwrap_or_default();
    let presentation = &mut state.presentation;
    match text(event, "subtype") {
        Some("init") => {
            presentation.awaiting |=
                (presentation.prompt.as_ref()).is_some_and(|p| p.event.is_some());
        }
        Some("session_state_changed") if event["state"] == "idle" => presentation.idle(),
        Some("task_started") => {
            if event["is_backgrounded"] == false {
                presentation.quiet.insert(task.to_string());
            }
            if text(event, "parent_task_id").is_some() {
                presentation.nested.insert(task.to_string());
            }
        }
        Some("task_updated") if event["patch"]["is_backgrounded"] == true => {
            presentation.quiet.remove(task);
        }
        Some("task_notification")
            if !presentation.quiet.remove(task) && !presentation.nested.contains(task) =>
        {
            let end = ends::system_end(event).and_then(|end| presentation.live_end(end));
            let summary = ends::summary_or_status(text(event, "summary"), text(event, "status"));
            let wake = UserPrompt::of_wake(event, Some(summary), end);
            let waiting = (presentation.prompt.as_ref()).is_some_and(|p| p.event.is_some());
            if waiting || presentation.in_turn() {
                presentation.queued.extend(wake);
            } else {
                presentation.prompt = wake;
            }
        }
        _ => {}
    }
}

pub(crate) fn observe_user(
    session: &crate::session::ClaudeSession,
    event: &Value,
    sink: &dyn SessionSink,
) {
    if text(event, "parent_tool_use_id").is_some() {
        return;
    }
    let continuation = continues_prompt(event);
    let replay = ["isReplay", "is_replay"]
        .iter()
        .any(|key| event.get(key).and_then(Value::as_bool) == Some(true));
    let mut state = session.state.lock_recover();
    let summary = notification_summary(event);
    if summary.is_some() && !continuation && (!replay || state.presentation.in_turn()) {
        let presentation = &mut state.presentation;
        let end = ends::notified_end(event).and_then(|end| presentation.live_end(end));
        presentation.notified(event, summary, end, replay);
        return;
    }
    if summary.is_none() && !continuation {
        state.presentation.typed_first();
    }
    if replay || (!continuation && state.presentation.epoch.is_some()) {
        state.presentation.invalidate(sink);
    }
    if !continuation {
        state.presentation.awaiting |= summary.is_none() && visible_prompt(event);
        state.presentation.prompt =
            PromptIdentity::from_entry(event, summary.is_some()).map(|identity| UserPrompt {
                identity,
                event: None,
                end: None,
            });
    }
}

/// A prompt the viewer sent: not a resume, a compaction summary or other
/// synthetic input.
fn visible_prompt(event: &Value) -> bool {
    ![
        "isMeta",
        "is_meta",
        "isSynthetic",
        "is_synthetic",
        "isCompactSummary",
    ]
    .iter()
    .any(|key| event.get(key).and_then(Value::as_bool) == Some(true))
}
