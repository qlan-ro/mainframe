//! When the CLI's `/compact` takes over the stream. The CLI reports each
//! command's `command_lifecycle` (`queued`, `started`, then `completed` or
//! `cancelled`) and queues the command behind a turn it is running, so that
//! turn's events stay the turn's until the command starts. A CLI that has
//! not reported lifecycles cannot say whose events are whose, so idle
//! compaction is not offered on it.
use serde_json::Value;

#[derive(Debug, Default)]
pub(crate) struct CompactionStart {
    reports_lifecycle: bool,
    /// Our `/compact`, from its write until its result or terminal state.
    /// Outlives a timeout or interrupt, which drop the request but not the
    /// command the CLI still holds.
    command: Option<String>,
    queued: bool,
    started: bool,
}

/// What an event says about our pending command.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum CommandState {
    Unchanged,
    /// The CLI dropped the command before running it.
    Dropped,
}

impl CompactionStart {
    pub(crate) fn reports_lifecycle(&self) -> bool {
        self.reports_lifecycle
    }

    pub(crate) fn begin(&mut self, command: &str) {
        self.command = Some(command.to_owned());
        self.queued = false;
        self.started = false;
    }

    pub(crate) fn end(&mut self) {
        self.command = None;
    }

    /// Observes `event` for our command.
    pub(crate) fn observe(&mut self, event: &Value) -> CommandState {
        let ty = event.get("type").and_then(Value::as_str);
        if ty == Some("command_lifecycle") {
            self.reports_lifecycle = true;
        }
        let Some(command) = self.command.as_deref() else {
            return CommandState::Unchanged;
        };
        if ty == Some("system")
            && event.get("subtype").and_then(Value::as_str) == Some("session_state_changed")
            && event.get("state").and_then(Value::as_str) == Some("idle")
        {
            // `idle` means nothing is queued: a command it had queued is gone.
            return self.drop_unstarted(self.queued);
        }
        if ty != Some("command_lifecycle")
            || event.get("command_uuid").and_then(Value::as_str) != Some(command)
        {
            return CommandState::Unchanged;
        }
        match event.get("state").and_then(Value::as_str) {
            Some("queued") => self.queued = true,
            Some("started") => self.started = true,
            // A started command still ends at its result.
            _ => return self.drop_unstarted(true),
        }
        CommandState::Unchanged
    }

    fn drop_unstarted(&mut self, gone: bool) -> CommandState {
        if !gone || self.started {
            return CommandState::Unchanged;
        }
        self.command = None;
        CommandState::Dropped
    }

    pub(crate) fn owns_stream(&self) -> bool {
        self.command.is_some() && self.started
    }
}
