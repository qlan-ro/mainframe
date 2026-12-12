//! When the CLI's `/compact` takes over the stream. A CLI that reports
//! command lifecycles queues the command behind a turn it is running, so that
//! turn's events stay the turn's until the command starts.
use serde_json::Value;

#[derive(Debug, Default)]
pub(crate) struct CompactionStart {
    reports_lifecycle: bool,
    started: bool,
}

impl CompactionStart {
    pub(crate) fn begin(&mut self) {
        self.started = false;
    }

    /// Observes `event`; returns whether the compaction owns the stream now.
    pub(crate) fn observe(&mut self, event: &Value, command_uuid: Option<&str>) -> bool {
        if event.get("type").and_then(Value::as_str) == Some("command_lifecycle") {
            self.reports_lifecycle = true;
            let ours = command_uuid.is_some()
                && event.get("command_uuid").and_then(Value::as_str) == command_uuid;
            if ours && event.get("state").and_then(Value::as_str) != Some("queued") {
                self.started = true;
            }
        }
        self.owns_stream()
    }

    /// Without lifecycle reports the command is taken to own the stream from
    /// the moment it is written, as before they existed.
    pub(crate) fn owns_stream(&self) -> bool {
        !self.reports_lifecycle || self.started
    }
}
