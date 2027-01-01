use mainframe_adapter_api::{AdapterError, ControlRequest, SessionSink, forward_session_sink};
use mainframe_types::{
    adapter::{MessageMetadata, SessionResult},
    chat::MessageContent,
};
use serde_json::{Value, json};
use tokio::sync::mpsc::UnboundedSender;

/// Sends what a session reports as one JSON value each, and, when asked to, each time it settles.
pub struct Sink(pub UnboundedSender<Value>, pub bool);
impl SessionSink for Sink {
    forward_session_sink!(
        on_compact,
        on_compact_start,
        on_plan_file,
        on_skill_file,
        on_queued_processed,
        on_cli_message,
        on_skill_loaded,
        on_subagent_child,
        on_pr_detected
    );
    fn on_context_usage(&self, u: mainframe_types::adapter::ContextUsage) {
        let _ = self
            .0
            .send(json!({"context":[u.total_tokens, u.max_tokens]}));
    }
    fn on_init(&self, id: &str) {
        let _ = self.0.send(json!(id));
    }
    fn on_todo_update(&self, todos: Vec<mainframe_types::chat::TodoItem>) {
        let _ = self.0.send(json!({ "todos": todos }));
    }
    fn on_result(&self, r: SessionResult) {
        let _ = self.0.send(json!(r.subtype));
    }
    fn on_message(&self, c: Vec<MessageContent>, m: Option<MessageMetadata>) {
        let mut block = json!(c)[0].clone();
        block["group"] = json!(m.and_then(|m| m.turn_group));
        let _ = self.0.send(block);
    }
    fn on_message_partial(&self, _: &str, c: Vec<MessageContent>) {
        let _ = self.0.send(json!({"partial":json!(c)[0]["text"]}));
    }
    fn on_message_partial_in_group(&self, _: &str, c: Vec<MessageContent>, group: &str) {
        let _ = self
            .0
            .send(json!({"partial":json!(c)[0]["text"],"group":group}));
    }
    fn on_tool_result(&self, c: Vec<MessageContent>, _: Option<String>) {
        let _ = self.0.send(json!(c)[0].clone());
    }
    fn on_permission(&self, r: ControlRequest) {
        let _ = self.0.send(json!(r));
    }
    fn on_background_permission(&self, r: ControlRequest, agent: &str) {
        let mut request = json!(r);
        request["apart"] = json!(agent);
        let _ = self.0.send(request);
    }
    fn on_permission_cancelled(&self, id: &str) {
        let _ = self.0.send(json!({"cancel":id}));
    }
    fn on_quiescent(&self) {
        if self.1 {
            let _ = self.0.send(json!("settled"));
        }
    }
    fn on_force_stopping(&self) {
        let _ = self.0.send(json!("force-stopping"));
    }
    fn on_exit(&self, code: Option<i32>) {
        let _ = self.0.send(json!({"exit":code}));
    }
    fn on_error(&self, e: AdapterError) {
        let _ = self.0.send(json!({"error":e.to_string()}));
    }
    fn on_available_commands(&self, c: Vec<mainframe_types::command::ProviderCommand>) {
        let c: Vec<_> = c
            .iter()
            .map(|c| json!([c.name, c.description, c.hint]))
            .collect();
        let _ = self.0.send(json!({"commands":c}));
    }
}
