use super::*;
use crate::history_tool_result::extract_tool_result_content;
use mainframe_types::task_progress::task_id_in;
use mainframe_types::todo_normalize::normalize_task_events;
use serde_json::json;

/// The main thread's task calls so far, in the shape `normalize_task_events`
/// folds, and whether the todo card shows the list they built. Each
/// `TaskCreate` carries the result that names its task.
pub(crate) async fn read_task_events(
    discovered: &DiscoveredFiles,
) -> Result<(Vec<Value>, bool), mainframe_adapter_api::AdapterError> {
    let files: Vec<_> = discovered.parent_files().cloned().collect();
    run_history_worker(move || {
        let mut calls = TaskCalls::default();
        for file in files {
            if let Err(error) = visit_lines(&file, |line| calls.observe(line)) {
                tracing::warn!(%error, "transcript unreadable for its task list");
            }
        }
        let shown = !calls.replaced && !normalize_task_events(&calls.events).is_empty();
        (calls.events, shown)
    })
    .await
}

#[derive(Default)]
struct TaskCalls {
    events: Vec<Value>,
    seen: HashSet<String>,
    creating: HashMap<String, Value>,
    /// A `TodoWrite` list took the card after the last task call.
    replaced: bool,
}

impl TaskCalls {
    fn observe(&mut self, line: &str) {
        // Skips the parse for lines with neither a todo tool name nor a "Task #N" result.
        if !line.contains("\"Task") && !line.contains("\"TodoWrite\"") {
            return;
        }
        let Ok(entry) = serde_json::from_str::<Value>(line) else {
            return;
        };
        if is_strict_true(entry.get("isSidechain")) {
            return;
        }
        let blocks = entry
            .pointer("/message/content")
            .and_then(Value::as_array)
            .into_iter()
            .flatten();
        for block in blocks {
            match block["type"].as_str() {
                Some("tool_use") => self.call(block),
                Some("tool_result") => self.created(block),
                _ => {}
            }
        }
    }

    fn call(&mut self, block: &Value) {
        let (Some(id), Some(name)) = (block["id"].as_str(), block["name"].as_str()) else {
            return;
        };
        if !matches!(name, "TaskCreate" | "TaskUpdate" | "TaskStop" | "TodoWrite")
            || !self.seen.insert(id.to_owned())
        {
            return;
        }
        if name == "TodoWrite" {
            self.replaced = true;
            return;
        }
        let event = json!({ "toolName": name, "args": block["input"] });
        if name == "TaskCreate" {
            self.creating.insert(id.to_owned(), event);
        } else {
            self.push(event);
        }
    }

    fn created(&mut self, block: &Value) {
        let Some(mut event) = block["tool_use_id"]
            .as_str()
            .and_then(|id| self.creating.remove(id))
        else {
            return;
        };
        let result = extract_tool_result_content(block.get("content"));
        if task_id_in(&result).is_some() {
            event["result"] = Value::String(result);
            self.push(event);
        }
    }

    fn push(&mut self, event: Value) {
        self.replaced = false;
        self.events.push(event);
    }
}
