//! The call-logging sink and session options the replay integration tests share.
#![allow(dead_code, reason = "Shared test helpers")] // each test binary uses a subset

use std::sync::{Arc, Mutex};
use std::time::Duration;

use mainframe_adapter_api::{AdapterError, SessionSink};
use mainframe_types::adapter::{ControlRequest, MessageMetadata, SessionOptions, SessionResult};
use mainframe_types::chat::MessageContent;
use mainframe_types::sync::LockExt as _;

/// Logs each sink call as a short string (`init:<id>`, `message`, `result`, …).
#[derive(Default)]
pub struct RecordingSink {
    calls: Mutex<Vec<String>>,
    changed: tokio::sync::Notify,
    /// When set, `on_plan_file("0")` blocks on the barrier twice, so a test can
    /// hold the pump mid-batch.
    plan_gate: Option<Arc<std::sync::Barrier>>,
}

impl RecordingSink {
    pub fn with_plan_gate(gate: Arc<std::sync::Barrier>) -> Self {
        Self {
            plan_gate: Some(gate),
            ..Self::default()
        }
    }

    pub async fn wait_for_calls(&self, count: usize) {
        tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                let changed = self.changed.notified();
                tokio::pin!(changed);
                changed.as_mut().enable();
                if self.calls().len() >= count {
                    return;
                }
                changed.await;
            }
        })
        .await
        .expect("recorded callbacks");
    }

    pub fn calls(&self) -> Vec<String> {
        self.calls.lock_recover().clone()
    }

    fn push(&self, call: impl Into<String>) {
        self.calls.lock_recover().push(call.into());
        self.changed.notify_waiters();
    }
}

impl SessionSink for RecordingSink {
    mainframe_adapter_api::forward_session_sink!(
        on_context_usage,
        on_skill_file,
        on_todo_update,
        on_pr_detected,
        on_cli_message,
        on_skill_loaded,
        on_subagent_child
    );

    fn on_init(&self, session_id: &str) {
        self.push(format!("init:{session_id}"));
    }

    fn on_message(&self, _content: Vec<MessageContent>, _metadata: Option<MessageMetadata>) {
        self.push("message");
    }

    fn on_tool_result(&self, _content: Vec<MessageContent>, _vendor_id: Option<String>) {
        self.push("tool-result");
    }

    fn on_permission(&self, _request: ControlRequest) {
        self.push("permission");
    }

    fn on_result(&self, _data: SessionResult) {
        self.push("result");
    }

    fn on_exit(&self, code: Option<i32>) {
        self.push(format!("exit:{code:?}"));
    }

    fn on_error(&self, error: AdapterError) {
        self.push(format!("error:{error}"));
    }

    fn on_compact(&self, _vendor_id: Option<&str>) {
        self.push("compact");
    }

    fn on_compact_start(&self) {
        self.push("compact-start");
    }

    fn on_plan_file(&self, file_path: &str) {
        if file_path == "0"
            && let Some(gate) = &self.plan_gate
        {
            gate.wait();
            gate.wait();
        }
        self.push(format!("plan:{file_path}"));
    }

    fn on_queued_processed(&self, uuid: &str) {
        self.push(format!("queued:{uuid}"));
    }
}

pub fn options(project_path: &str) -> SessionOptions {
    SessionOptions {
        project_path: project_path.to_string(),
        chat_id: None,
        mainframe_chat_id: "chat-1".to_string(),
        session_file_path: None,
        fork_source: None,
    }
}
