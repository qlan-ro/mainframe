//! Folds Claude's V2 task-tool calls (`TaskCreate`, `TaskUpdate`, `TaskStop`)
//! into the chat's todo list.

use std::collections::HashMap;

use serde_json::Value;

use crate::chat::{TodoItem, TodoStatus};
use crate::task_progress::extract_task_id;

/// The todo list after replaying `events` in order. Each event is
/// `{ toolName, args, result? }`; anything else is ignored.
pub fn normalize_task_events(events: &[Value]) -> Vec<TodoItem> {
    let mut list = TaskList::default();
    for event in events {
        let args = event.get("args");
        match event.get("toolName").and_then(Value::as_str) {
            Some("TaskCreate") => list.create(event.get("result"), args),
            Some("TaskUpdate") => list.update(args),
            Some("TaskStop") => list.stop(args),
            _ => {}
        }
    }
    list.into_todos()
}

struct Task {
    subject: String,
    active_form: String,
    /// `None` while the task is deleted; a later status update brings it back.
    status: Option<TodoStatus>,
}

#[derive(Default)]
struct TaskList {
    tasks: Vec<Task>,
    by_id: HashMap<String, usize>,
    /// The highest numeric id in `by_id`, 0 when there is none.
    highest_id: u64,
}

impl TaskList {
    fn create(&mut self, result: Option<&Value>, args: Option<&Value>) {
        let id = result
            .and_then(extract_task_id)
            .unwrap_or_else(|| self.next_id());
        let subject = arg_str(args, "subject").map_or_else(|| format!("Task #{id}"), str::to_owned);
        let active_form =
            arg_str(args, "activeForm").map_or_else(|| subject.clone(), str::to_owned);
        if let Some(task) = self.get_mut(&id) {
            // An update for this id arrived first (a partial history): keep its status.
            task.subject = subject;
            task.active_form = active_form;
            return;
        }
        self.insert(id, subject, active_form);
    }

    fn update(&mut self, args: Option<&Value>) {
        let Some(id) = arg_str(args, "taskId") else {
            return;
        };
        let status = arg_str(args, "status");
        let subject = arg_str(args, "subject");
        let active_form = arg_str(args, "activeForm");
        if let Some(task) = self.get_mut(id) {
            if let Some(status) = status {
                task.set_status(status);
            }
            if let Some(subject) = subject {
                task.subject = subject.to_owned();
            }
            if let Some(active_form) = active_form {
                task.active_form = active_form.to_owned();
            }
            return;
        }
        let subject = subject.map_or_else(|| format!("Task #{id}"), str::to_owned);
        let active_form = active_form.map_or_else(|| subject.clone(), str::to_owned);
        self.insert(id.to_owned(), subject, active_form);
        if let (Some(status), Some(task)) = (status, self.tasks.last_mut()) {
            task.set_status(status);
        }
    }

    fn stop(&mut self, args: Option<&Value>) {
        if let Some(task) = arg_str(args, "taskId").and_then(|id| self.get_mut(id)) {
            task.status = None;
        }
    }

    /// The id the CLI gives a `TaskCreate` whose result is not known yet: ids
    /// count up from 1, so it is one past the highest numeric id seen.
    fn next_id(&self) -> String {
        self.highest_id.saturating_add(1).to_string()
    }

    fn get_mut(&mut self, id: &str) -> Option<&mut Task> {
        let idx = *self.by_id.get(id)?;
        self.tasks.get_mut(idx)
    }

    fn insert(&mut self, id: String, subject: String, active_form: String) {
        if let Ok(numeric) = id.parse::<u64>() {
            self.highest_id = self.highest_id.max(numeric);
        }
        self.by_id.insert(id, self.tasks.len());
        self.tasks.push(Task {
            subject,
            active_form,
            status: Some(TodoStatus::Pending),
        });
    }

    fn into_todos(self) -> Vec<TodoItem> {
        self.tasks
            .into_iter()
            .filter_map(|task| {
                Some(TodoItem {
                    status: task.status?,
                    content: task.subject,
                    active_form: task.active_form,
                    priority: None,
                })
            })
            .collect()
    }
}

impl Task {
    /// Applies a `TaskUpdate` status: `deleted` hides the task, and any other
    /// unknown value reads as pending.
    fn set_status(&mut self, status: &str) {
        self.status = match status {
            "deleted" => None,
            "completed" => Some(TodoStatus::Completed),
            "in_progress" => Some(TodoStatus::InProgress),
            _ => Some(TodoStatus::Pending),
        };
    }
}

/// `args.<key>` when it is a non-empty string.
fn arg_str<'a>(args: Option<&'a Value>, key: &str) -> Option<&'a str> {
    args?
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

#[cfg(test)]
#[path = "todo_normalize_tests.rs"]
mod tests;
