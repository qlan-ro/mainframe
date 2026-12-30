//! What every `events.rs` test drives: a session, and a sink that logs each
//! callback with its payload, so a test compares everything an event reached.

use super::*;
use crate::session::ClaudeSession;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_claude_workflows::store::ClaudeWorkflowStore;
use mainframe_types::adapter::{DetectedPr, MessageMetadata, ProviderQuota, SessionOptions};
use mainframe_types::chat::{MessageContent, TodoItem};
use mainframe_types::context::SkillFileEntry;
use serde_json::json;
use std::sync::{Arc, Mutex};

type Log = Vec<(&'static str, Value)>;

#[derive(Default)]
pub(crate) struct RecordingSink(Mutex<Log>);

impl RecordingSink {
    pub(crate) fn auto_refusals(&self) -> usize {
        let modes = self.all("on_effective_permission_mode");
        modes.iter().filter(|refused| **refused == true).count()
    }

    /// The payloads `callback` received, in order.
    pub(crate) fn all(&self, callback: &str) -> Vec<Value> {
        let log = self.0.lock().unwrap();
        let calls = log.iter().filter(|(name, _)| *name == callback);
        calls.map(|(_, payload)| payload.clone()).collect()
    }
}

macro_rules! log_callbacks {
    ($($method:ident($($arg:ident: $ty:ty),*) => $payload:expr;)*) => {
        $(fn $method(&self, $($arg: $ty),*) {
            self.0.lock().unwrap().push((stringify!($method), json!($payload)));
        })*
    };
}

impl SessionSink for RecordingSink {
    mainframe_adapter_api::forward_session_sink!(on_exit);
    log_callbacks! {
        on_effective_permission_mode(auto_refused: bool) => auto_refused;
        on_init(session_id: &str) => session_id;
        on_available_commands(commands: Vec<mainframe_types::command::ProviderCommand>) =>
            commands.into_iter().map(|command| command.name).collect::<Vec<_>>();
        on_message(content: Vec<MessageContent>, metadata: Option<MessageMetadata>) =>
            json!({"id": metadata.and_then(|m| m.vendor_id), "content": content});
        on_tool_result(content: Vec<MessageContent>, id: Option<String>) => json!({"id": id, "content": content});
        on_message_partial(id: &str, content: Vec<MessageContent>) => json!({"id": id, "content": content});
        on_permission(request: ControlRequest) => json!({
            "grantable": request.suggestions.iter().map(ControlUpdate::grantable).collect::<Vec<_>>(),
            "request": request,
        });
        on_permission_cancelled(request_id: &str) => request_id;
        on_result(data: SessionResult) => data;
        on_force_stopping() => Value::Null;
        on_error(error: AdapterError) => error.to_string();
        on_compact(id: Option<&str>) => id;
        on_compact_start() => Value::Null;
        on_compact_reset() => Value::Null;
        on_context_usage(usage: ContextUsage) => usage;
        on_plan_file(file_path: &str) => file_path;
        on_skill_file(entry: SkillFileEntry) => entry;
        on_queued_processed(uuid: &str) => uuid;
        on_todo_update(todos: Vec<TodoItem>) => todos;
        on_pr_detected(pr: DetectedPr) => pr;
        on_stop_hook_status(status: Option<&str>) => status;
        on_cli_message(text: &str) => text;
        on_notice(notice: mainframe_types::acp::update::Notice) => notice;
        on_skill_loaded(entry: mainframe_adapter_api::LoadedSkill) => entry;
        on_subagent_child(parent: &str, blocks: Vec<MessageContent>) => json!({"parent": parent, "blocks": blocks});
        on_subagent_record(parent: &str, uuid: &str, is_user: bool, blocks: Vec<MessageContent>) =>
            json!({"parent": parent, "uuid": uuid, "isUser": is_user, "blocks": blocks});
        on_trust_required(project_path: &str) => project_path;
        on_provider_quota(adapter_id: &str, quota: ProviderQuota) => json!({"adapter": adapter_id, "quota": quota});
        on_attention_request(message: &str) => message;
        on_api_retry(attempt: i64, reason: Option<String>) => json!([attempt, reason]);
        on_artifact_published(url: &str) => url;
    }
}

pub(super) const CHAT: &str = "test-chat-id";

pub(super) fn session_at(path: &str, tracker: Arc<BackgroundTaskTracker>) -> Arc<ClaudeSession> {
    let session = Arc::new(ClaudeSession::new(
        SessionOptions {
            codex_home: None,
            project_path: path.to_string(),
            chat_id: None,
            mainframe_chat_id: CHAT.to_string(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        tracker,
        Arc::new(ClaudeWorkflowStore::new()),
        mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"),
    ));
    session.init_weak();
    session
}

pub(super) fn session() -> Arc<ClaudeSession> {
    session_at("/tmp", Arc::default())
}

pub(super) fn feed(session: &ClaudeSession, sink: &RecordingSink, event: Value) {
    handle_stdout(session, format!("{event}\n").as_bytes(), sink);
}

/// Feeds `events` to a new session.
pub(crate) fn run(events: impl IntoIterator<Item = Value>) -> RecordingSink {
    let (session, sink) = (session(), RecordingSink::default());
    for event in events {
        feed(&session, &sink, event);
    }
    sink
}

/// Everything `event` reached in a new session.
pub(super) fn reached(event: Value) -> Log {
    run([event]).0.into_inner().unwrap()
}

pub(super) fn with(mut event: Value, fields: Value) -> Value {
    let fields = fields.as_object().unwrap().clone();
    event.as_object_mut().unwrap().extend(fields);
    event
}

pub(super) fn assistant(content: Value) -> Value {
    json!({"type": "assistant", "message": {"model": "claude", "content": content}})
}

pub(super) fn tool(id: &str, name: &str, input: Value) -> Value {
    json!({"type": "tool_use", "id": id, "name": name, "input": input})
}

#[path = "events_tests_messages.rs"]
mod messages;
#[path = "events_tests_result_errors.rs"]
mod result_errors;
#[path = "events_tests_session.rs"]
mod session_events;
#[path = "events_tests_streams.rs"]
mod streams;
#[path = "events_tests_tasks.rs"]
mod tasks;
