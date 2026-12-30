//! Shared test support: a `SessionSink` that records the callbacks the codex
//! event-mapper / approval-handler drive.

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use mainframe_adapter_api::{AdapterError, ControlRequest, SessionSink};
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_adapter_codex::thread_registry::ThreadRegistryDeps;
use mainframe_types::adapter::{ContextUsage, MessageMetadata, ProviderQuota, SessionResult};
use mainframe_types::chat::{MessageContent, TodoItem};
use serde_json::Value;

#[derive(Default)]
pub struct Recorded {
    pub messages: Vec<Vec<MessageContent>>,
    pub tool_results: Vec<Vec<MessageContent>>,
    pub permissions: Vec<ControlRequest>,
    pub cancellations: Vec<String>,
    pub results: Vec<SessionResult>,
    pub todos: Vec<Vec<TodoItem>>,
    pub inits: Vec<String>,
    pub compacts: usize,
    pub compact_starts: usize,
    pub provider_quotas: Vec<(String, ProviderQuota)>,
    /// Every block from every `on_message`/`on_tool_result` call, flattened and
    /// in emission order — `nested_blocks`/`top_level_blocks` read this.
    pub ordered_blocks: Vec<MessageContent>,
    pub cli_messages: Vec<String>,
    /// `vendor_id`s from every `on_message`/`on_tool_result` call, in order.
    pub message_vendor_ids: Vec<Option<String>>,
    pub tool_result_vendor_ids: Vec<Option<String>>,
    pub context_usages: Vec<ContextUsage>,
    /// Every `on_message_partial(id, content)` call, in order.
    pub partials: Vec<(String, Vec<MessageContent>)>,
    /// Every `on_error` message, in order.
    pub errors: Vec<String>,
    /// Every `on_api_retry(attempt, reason)` call, in order.
    pub retries: Vec<(i64, Option<String>)>,
    /// Every `on_subagent_facts(call, facts)` call, in order.
    pub subagent_facts: Vec<(String, Value)>,
    /// Every `on_queued_processed(uuid)` call, in order.
    pub read_prompts: Vec<String>,
}

#[derive(Clone, Default)]
pub struct Recorder(pub Arc<Mutex<Recorded>>);

impl Recorder {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn sink(&self) -> Arc<dyn SessionSink> {
        Arc::new(RecordingSink(self.0.clone()))
    }
    pub fn messages(&self) -> Vec<Vec<MessageContent>> {
        self.0.lock().unwrap().messages.clone()
    }
    pub fn subagent_facts(&self) -> Vec<(String, Value)> {
        self.0.lock().unwrap().subagent_facts.clone()
    }
    pub fn tool_results(&self) -> Vec<Vec<MessageContent>> {
        self.0.lock().unwrap().tool_results.clone()
    }
    pub fn permissions(&self) -> Vec<ControlRequest> {
        self.0.lock().unwrap().permissions.clone()
    }
    pub fn results(&self) -> Vec<SessionResult> {
        self.0.lock().unwrap().results.clone()
    }
    /// Every `on_init(session_id)` call, in order: a fork's first
    /// spawn reports the *new* thread id here, not the parent's.
    pub fn inits(&self) -> Vec<String> {
        self.0.lock().unwrap().inits.clone()
    }
    pub fn clear_messages(&self) {
        self.0.lock().unwrap().messages.clear();
    }
    pub fn provider_quotas(&self) -> Vec<(String, ProviderQuota)> {
        self.0.lock().unwrap().provider_quotas.clone()
    }
    pub fn errors(&self) -> Vec<String> {
        self.0.lock().unwrap().errors.clone()
    }
    pub fn compacts(&self) -> usize {
        self.0.lock().unwrap().compacts
    }
    pub fn compact_starts(&self) -> usize {
        self.0.lock().unwrap().compact_starts
    }
    pub fn cli_messages(&self) -> Vec<String> {
        self.0.lock().unwrap().cli_messages.clone()
    }
    pub fn message_vendor_ids(&self) -> Vec<Option<String>> {
        self.0.lock().unwrap().message_vendor_ids.clone()
    }
    pub fn tool_result_vendor_ids(&self) -> Vec<Option<String>> {
        self.0.lock().unwrap().tool_result_vendor_ids.clone()
    }
    pub fn context_usages(&self) -> Vec<ContextUsage> {
        self.0.lock().unwrap().context_usages.clone()
    }
    pub fn partials(&self) -> Vec<(String, Vec<MessageContent>)> {
        self.0.lock().unwrap().partials.clone()
    }
    /// Every recorded message/tool-result block whose `parentToolUseId` equals
    /// `card_id`, in emission order.
    pub fn nested_blocks(&self, card_id: &str) -> Vec<Value> {
        self.0
            .lock()
            .unwrap()
            .ordered_blocks
            .iter()
            .map(|b| serde_json::to_value(b).expect("block serializes"))
            .filter(|v| v.get("parentToolUseId").and_then(Value::as_str) == Some(card_id))
            .collect()
    }
    /// Every recorded message/tool-result block with no `parentToolUseId`.
    pub fn top_level_blocks(&self) -> Vec<Value> {
        self.0
            .lock()
            .unwrap()
            .ordered_blocks
            .iter()
            .map(|b| serde_json::to_value(b).expect("block serializes"))
            .filter(|v| v.get("parentToolUseId").is_none())
            .collect()
    }
    pub fn retries(&self) -> Vec<(i64, Option<String>)> {
        self.0.lock().unwrap().retries.clone()
    }
}

struct RecordingSink(Arc<Mutex<Recorded>>);

impl SessionSink for RecordingSink {
    fn on_subagent_facts(&self, tool_use_id: &str, facts: Value) {
        self.0
            .lock()
            .unwrap()
            .subagent_facts
            .push((tool_use_id.to_string(), facts));
    }
    mainframe_adapter_api::forward_session_sink!(
        on_exit,
        on_plan_file,
        on_skill_file,
        on_pr_detected,
        on_skill_loaded,
        on_subagent_child
    );

    fn on_init(&self, session_id: &str) {
        self.0.lock().unwrap().inits.push(session_id.to_string());
    }
    fn on_message(&self, content: Vec<MessageContent>, metadata: Option<MessageMetadata>) {
        let mut recorded = self.0.lock().unwrap();
        recorded.ordered_blocks.extend(content.iter().cloned());
        recorded.messages.push(content);
        recorded
            .message_vendor_ids
            .push(metadata.and_then(|m| m.vendor_id));
    }
    fn on_tool_result(&self, content: Vec<MessageContent>, vendor_id: Option<String>) {
        let mut recorded = self.0.lock().unwrap();
        recorded.ordered_blocks.extend(content.iter().cloned());
        recorded.tool_results.push(content);
        recorded.tool_result_vendor_ids.push(vendor_id);
    }
    fn on_permission(&self, request: ControlRequest) {
        self.0.lock().unwrap().permissions.push(request);
    }
    fn on_permission_cancelled(&self, request_id: &str) {
        self.0
            .lock()
            .unwrap()
            .cancellations
            .push(request_id.to_string());
    }
    fn on_result(&self, data: SessionResult) {
        self.0.lock().unwrap().results.push(data);
    }
    fn on_error(&self, error: AdapterError) {
        self.0.lock().unwrap().errors.push(error.to_string());
    }
    fn on_compact(&self, _vendor_id: Option<&str>) {
        self.0.lock().unwrap().compacts += 1;
    }
    fn on_compact_start(&self) {
        self.0.lock().unwrap().compact_starts += 1;
    }
    fn on_context_usage(&self, usage: ContextUsage) {
        self.0.lock().unwrap().context_usages.push(usage);
    }
    fn on_message_partial(&self, api_message_id: &str, content: Vec<MessageContent>) {
        self.0
            .lock()
            .unwrap()
            .partials
            .push((api_message_id.to_string(), content));
    }
    fn on_todo_update(&self, todos: Vec<TodoItem>) {
        self.0.lock().unwrap().todos.push(todos);
    }
    fn on_cli_message(&self, text: &str) {
        self.0.lock().unwrap().cli_messages.push(text.to_string());
    }
    fn on_provider_quota(&self, adapter_id: &str, quota: ProviderQuota) {
        self.0
            .lock()
            .unwrap()
            .provider_quotas
            .push((adapter_id.to_string(), quota));
    }
    fn on_queued_processed(&self, uuid: &str) {
        self.0.lock().unwrap().read_prompts.push(uuid.to_string());
    }
    fn on_api_retry(&self, attempt: i64, reason: Option<String>) {
        self.0.lock().unwrap().retries.push((attempt, reason));
    }
}

/// Absolute path to a fixture under `tests/fixtures/`.
pub fn capture_path(name: &str) -> String {
    format!(
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/{}"),
        name
    )
}

/// Replay a captured JSONL notification stream through `handle_notification`,
/// one line per notification, in file order.
pub fn replay_capture(path: &str, rec: &Recorder, state: &mut CodexSessionState) {
    let raw = fs::read_to_string(path).expect("read capture");
    let sink = rec.sink();
    for line in raw.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let value: Value = serde_json::from_str(line).expect("capture line is valid JSON");
        let method = value
            .get("method")
            .and_then(Value::as_str)
            .expect("capture line has a method")
            .to_string();
        let params = value.get("params").cloned().unwrap_or(Value::Null);
        handle_notification(&method, &params, &sink, state);
    }
}

/// A `threads` row for `temp_registry`: `(id, agent_nickname, agent_role,
/// rollout_path)`.
pub type RegistryRow<'a> = (&'a str, Option<&'a str>, Option<&'a str>, Option<&'a str>);

/// Seed a throwaway `threads` table shaped like Codex's `state_5.sqlite` and
/// return `ThreadRegistryDeps` pointing at it.
pub fn temp_registry(rows: &[RegistryRow<'_>]) -> (tempfile::TempDir, ThreadRegistryDeps) {
    let dir = tempfile::tempdir().expect("tempdir");
    let path: PathBuf = dir.path().join("state_5.sqlite");
    let db = rusqlite::Connection::open(&path).expect("open sqlite");
    db.execute(
        "CREATE TABLE threads (id TEXT PRIMARY KEY, agent_nickname TEXT, agent_role TEXT, rollout_path TEXT)",
        [],
    )
    .expect("create threads table");
    for (id, nickname, role, rollout_path) in rows {
        db.execute(
            "INSERT INTO threads (id, agent_nickname, agent_role, rollout_path) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![id, nickname, role, rollout_path],
        )
        .expect("insert row");
    }
    let deps = ThreadRegistryDeps {
        db_path: Some(path),
    };
    (dir, deps)
}
