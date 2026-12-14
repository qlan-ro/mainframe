//! Claude clears its `compacting` status before it streams the boundary, so a
//! cleared status only ends a compaction once the stream moves on without one.

use super::*;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum CompactionProgress {
    #[default]
    Idle,
    Running,
    Settling,
}

impl ClaudeSession {
    pub(crate) fn handle_compact_status(&self, event: &Value, sink: &dyn SessionSink) {
        match event.get("status") {
            Some(Value::String(status)) if status == "compacting" => self.start_compaction(sink),
            Some(Value::Null) if event.get("permissionMode").is_none() => {
                let mut state = self.state();
                if state.compacting == CompactionProgress::Running {
                    state.compacting = CompactionProgress::Settling;
                }
            }
            _ => {}
        }
    }

    fn start_compaction(&self, sink: &dyn SessionSink) {
        let previous = std::mem::replace(&mut self.state().compacting, CompactionProgress::Running);
        match previous {
            CompactionProgress::Running => {}
            CompactionProgress::Settling => {
                sink.on_compact_reset();
                sink.on_compact_start();
            }
            CompactionProgress::Idle => sink.on_compact_start(),
        }
    }

    /// The boundary completes the compaction, so no reset follows it.
    pub(crate) fn complete_compaction(&self) {
        self.state().compacting = CompactionProgress::Idle;
    }

    /// A result or exit ends any compaction still open without a boundary.
    pub(crate) fn end_compaction(&self, sink: &dyn SessionSink) {
        let previous = std::mem::take(&mut self.state().compacting);
        if previous != CompactionProgress::Idle {
            sink.on_compact_reset();
        }
    }

    /// Top-level conversation output after a cleared status means no boundary came.
    pub(crate) fn settle_compaction(&self, event: &Value, sink: &dyn SessionSink) {
        let resumes = matches!(
            event.get("type").and_then(Value::as_str),
            Some("assistant" | "user" | "stream_event")
        ) && event.get("parent_tool_use_id").is_none_or(Value::is_null);
        if resumes && self.state().compacting == CompactionProgress::Settling {
            self.end_compaction(sink);
        }
    }
}
