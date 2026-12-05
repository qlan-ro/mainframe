//! Reads the task id out of a V2 task-tool (`TaskCreate`) result. The daemon's
//! subject backfill, the history tail checks and the live todo reducer all use
//! it, so they agree on which task a result names.

use serde_json::Value;

const TASK_ID_PREFIX: &str = "Task #";

/// The digits after the first `Task #` that a digit follows
/// (`"Task #12 created"` → `"12"`), the match of the regex `/Task #(\d+)/`.
pub fn task_id_in(text: &str) -> Option<&str> {
    text.match_indices(TASK_ID_PREFIX).find_map(|(at, prefix)| {
        let rest = &text[at + prefix.len()..];
        let len = rest.bytes().take_while(u8::is_ascii_digit).count();
        (len > 0).then(|| &rest[..len])
    })
}

/// Text of a task tool result: a bare string or a `ToolCallResult`-shaped `{ content }`.
fn task_result_text(result: &Value) -> Option<&str> {
    match result {
        Value::String(text) => Some(text),
        Value::Object(map) => map.get("content").and_then(Value::as_str),
        _ => None,
    }
}

/// The task id a `TaskCreate` result names, or `None` when it names none.
pub fn extract_task_id(result: &Value) -> Option<String> {
    task_result_text(result)
        .and_then(task_id_in)
        .map(str::to_owned)
}

#[cfg(test)]
#[path = "task_progress_tests.rs"]
mod tests;
