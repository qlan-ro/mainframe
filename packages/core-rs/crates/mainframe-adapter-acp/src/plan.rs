use mainframe_types::chat::{TodoItem, TodoPriority, TodoStatus};
use serde_json::Value;

pub fn todos(entries: &Value) -> Vec<TodoItem> {
    let Some(entries) = entries.as_array() else {
        return Vec::new();
    };
    entries.iter().filter_map(todo).collect()
}

fn todo(entry: &Value) -> Option<TodoItem> {
    let content = entry["content"].as_str()?.to_string();
    let status = match entry["status"].as_str()? {
        "pending" => TodoStatus::Pending,
        "in_progress" => TodoStatus::InProgress,
        "completed" => TodoStatus::Completed,
        _ => return None,
    };
    let priority = match entry["priority"].as_str() {
        Some("high") => Some(TodoPriority::High),
        Some("medium") => Some(TodoPriority::Medium),
        Some("low") => Some(TodoPriority::Low),
        _ => None,
    };
    Some(TodoItem {
        active_form: content.clone(),
        content,
        status,
        priority,
    })
}
