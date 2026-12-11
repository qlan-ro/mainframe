//! Live and history halves of the Claude parity tests.

use std::sync::Arc;

use mainframe_adapter_claude::events::handle_stdout;
use mainframe_adapter_claude::history::load_history;
use mainframe_adapter_claude::session::ClaudeSession;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_claude_workflows::store::ClaudeWorkflowStore;
use mainframe_display::display_pipeline::prepare_messages_for_client;
use mainframe_types::adapter::SessionOptions;
use mainframe_types::display::DisplayMessage;
use serde_json::Value;

use crate::parity_support::{LiveChat, claude_categories, remap};

const CHAT_ID: &str = "chat-turn-parity";
const PROJECT_PATH: &str = "/tmp/turn-parity";

pub fn lines(raw: &str) -> Vec<Value> {
    raw.lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| serde_json::from_str(l).unwrap())
        .collect()
}

fn session() -> Arc<ClaudeSession> {
    let session = Arc::new(ClaudeSession::new(
        SessionOptions {
            codex_home: None,
            project_path: PROJECT_PATH.to_string(),
            chat_id: None,
            mainframe_chat_id: CHAT_ID.to_string(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        Arc::new(BackgroundTaskTracker::new()),
        Arc::new(ClaudeWorkflowStore::new()),
        mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"),
    ));
    session.init_weak();
    session
}

/// The prompt a person typed: a top-level user entry that is neither a tool
/// result nor a CLI-injected notification. The daemon's send path appends
/// it; the CLI echoes it back with `isReplay` (Mainframe spawns it with
/// `--replay-user-messages`), which is how live learns the prompt's id.
fn human_prompt(entry: &Value) -> Option<String> {
    if entry["type"] != "user" || entry.get("parent_tool_use_id").is_some() {
        return None;
    }
    let content = &entry["message"]["content"];
    let text = content.as_str().map(str::to_string).or_else(|| {
        let blocks = content.as_array()?;
        if blocks.iter().any(|b| b["type"] == "tool_result") {
            return None;
        }
        blocks
            .iter()
            .find_map(|b| b["text"].as_str().map(str::to_string))
    })?;
    (!text.trim_start().starts_with("<task-notification>")).then_some(text)
}

/// A transcript entry as stream-json delivers it: the session under
/// `session_id`, and a `result` event after each top-level reply that ends
/// its turn (stream-json closes every turn with one; the JSONL keeps none).
fn stream_json(entry: &Value) -> Vec<Value> {
    let mut event = entry.clone();
    let session = entry["sessionId"].clone();
    event["session_id"] = session.clone();
    let ends_turn = entry["type"] == "assistant"
        && entry.get("parent_tool_use_id").is_none()
        && entry["message"]["stop_reason"] == "end_turn";
    let mut events = vec![event];
    if ends_turn {
        events.push(serde_json::json!({
            "type": "result", "subtype": "success", "is_error": false,
            "duration_ms": 1000, "session_id": session,
        }));
    }
    events
}

/// A recording with its `parentUuid` chain whole again: the golden
/// recording dropped the progress and attachment records the CLI writes
/// between a prompt and its replies, so some replies name a parent the file
/// no longer holds. History finds a reply's prompt along that chain; each
/// dangling link is pointed at the record before it, as the full file had.
pub fn whole_chain(raw: &str) -> String {
    let mut seen = std::collections::HashSet::new();
    let mut previous: Option<String> = None;
    lines(raw)
        .into_iter()
        .map(|mut entry| {
            let dangling = entry["parentUuid"]
                .as_str()
                .is_some_and(|parent| !seen.contains(parent));
            if dangling && let Some(previous) = &previous {
                entry["parentUuid"] = Value::String(previous.clone());
            }
            if let Some(uuid) = entry["uuid"].as_str() {
                seen.insert(uuid.to_string());
                previous = Some(uuid.to_string());
            }
            format!("{}\n", serde_json::to_string(&entry).unwrap())
        })
        .collect()
}

pub fn run_live(stream: &[Value]) -> Vec<DisplayMessage> {
    let live = LiveChat::new(claude_categories());
    let session = session();
    let sink = live.handler.build_sink(CHAT_ID, Some("session".into()));
    for entry in stream {
        let mut entry = entry.clone();
        if let Some(text) = human_prompt(&entry) {
            live.send_user(CHAT_ID, &text, entry["uuid"].as_str().unwrap());
            entry["isReplay"] = Value::Bool(true);
        }
        for event in stream_json(&entry) {
            let line = format!("{}\n", serde_json::to_string(&event).unwrap());
            handle_stdout(&session, line.as_bytes(), sink.as_ref());
        }
    }
    live.display(CHAT_ID, &claude_categories())
}

pub async fn run_history(
    session_id: &str,
    transcript: &str,
    children: &[(&str, &str)],
) -> Vec<DisplayMessage> {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(format!("{session_id}.jsonl"));
    tokio::fs::write(&path, transcript).await.unwrap();
    if !children.is_empty() {
        let sub = dir.path().join(session_id).join("subagents");
        tokio::fs::create_dir_all(&sub).await.unwrap();
        for (agent, body) in children {
            tokio::fs::write(sub.join(format!("agent-{agent}.jsonl")), body)
                .await
                .unwrap();
        }
    }
    let raw = load_history(session_id, PROJECT_PATH, Some(path.to_str().unwrap()))
        .await
        .unwrap();
    prepare_messages_for_client(&remap(raw, CHAT_ID), Some(&claude_categories()))
}
