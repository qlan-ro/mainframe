//! What Grok reports beside the ACP updates: its own turns, its background work,
//! its compactions and the size of each model's context.

use crate::connection::Wire;
use mainframe_types::sync::LockExt;
use serde_json::{Value, json};

/// The name of one of xAI's own methods, which ACP sends with a leading underscore.
pub fn method(name: &str) -> Option<&str> {
    name.strip_prefix('_').unwrap_or(name).strip_prefix("x.ai/")
}

pub fn receive(wire: &Wire, method: &str, p: &Value) {
    if method == "models/update" {
        return wire.stream.lock_recover().windows(p);
    }
    let session = wire.stream.lock_recover().session.clone();
    let u = &p["update"];
    if session.is_none() || session.as_deref() != p["sessionId"].as_str() {
        return of_an_agent(wire, &p["sessionId"], u);
    }
    match method {
        "queue/changed" => match p["runningPromptId"].as_str() {
            Some(name) => wire.turn_runs(name),
            None => wire.turn_ended(&Value::Null, json!({"stopReason":"end_turn"})),
        },
        "task_backgrounded" => {
            if let Some(id) = u["task_id"].as_str() {
                wire.background.lock_recover().command_started(id);
            }
        }
        "task_completed" => ended(wire, &u["task_snapshot"]["task_id"], u),
        "session_notification" => notification(wire, u),
        _ => {}
    }
}

/// An agent's own agents ask the person too.
fn of_an_agent(wire: &Wire, session: &Value, u: &Value) {
    let mut background = wire.background.lock_recover();
    let known = session
        .as_str()
        .is_some_and(|id| background.holds_agent(id));
    match (u["sessionUpdate"].as_str(), u["subagent_id"].as_str()) {
        (Some("subagent_spawned"), Some(id)) if known => background.nested_started(id),
        (Some("subagent_finished"), Some(id)) => background.nested_ended(id),
        _ => {}
    }
}

fn notification(wire: &Wire, u: &Value) {
    match u["sessionUpdate"].as_str() {
        Some("turn_completed") => {
            wire.turn_ended(&u["prompt_id"], json!({"stopReason":u["stop_reason"]}))
        }
        Some("subagent_spawned") => {
            if let Some(id) = u["subagent_id"].as_str() {
                wire.background.lock_recover().agent_started(id);
            }
        }
        Some("subagent_finished") => ended(wire, &u["subagent_id"], u),
        Some(step @ ("auto_compact_started" | "auto_compact_completed")) => {
            wire.stream.lock_recover().flush(wire.sink.as_deref());
            match &wire.sink {
                Some(sink) if step == "auto_compact_started" => sink.on_compact_start(),
                Some(sink) => sink.on_compact(None),
                None => {}
            }
        }
        Some("auto_compact_failed" | "auto_compact_cancelled") => {
            if let Some(sink) = &wire.sink {
                sink.on_compact_reset();
            }
        }
        _ => {}
    }
}

fn ended(wire: &Wire, id: &Value, u: &Value) {
    let Some(id) = id.as_str() else {
        return;
    };
    let mut background = wire.background.lock_recover();
    background.ended(id, u["will_wake"] == true);
    drop(background);
    // Also when Grok says it will go on: only that lets the chat notice if it never does.
    if !wire.busy()
        && let Some(sink) = &wire.sink
    {
        sink.on_quiescent();
    }
}
