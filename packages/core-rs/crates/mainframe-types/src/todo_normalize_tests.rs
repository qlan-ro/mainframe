use super::*;
use serde_json::json;

fn todo(content: &str, status: TodoStatus, active_form: &str) -> TodoItem {
    TodoItem {
        content: content.to_string(),
        status,
        active_form: active_form.to_string(),
    }
}

fn normalize(events: &Value) -> Vec<TodoItem> {
    normalize_task_events(events.as_array().expect("events array"))
}

#[test]
fn task_v2_maps_task_create_events_to_pending_todos() {
    let events = json!([
        { "toolName": "TaskCreate", "args": { "subject": "Write tests", "activeForm": "Writing tests" }, "result": "Task #1 created" },
    ]);
    let result = normalize(&events);
    assert_eq!(result.len(), 1);
    assert_eq!(
        result[0],
        todo("Write tests", TodoStatus::Pending, "Writing tests")
    );
}

#[test]
fn task_v2_update_changes_status_of_existing_task() {
    let events = json!([
        { "toolName": "TaskCreate", "args": { "subject": "Task A" }, "result": "Task #1 created" },
        { "toolName": "TaskUpdate", "args": { "taskId": "1", "status": "in_progress" } },
    ]);
    let result = normalize(&events);
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].status, TodoStatus::InProgress);
}

#[test]
fn task_v2_update_marks_task_completed() {
    let events = json!([
        { "toolName": "TaskCreate", "args": { "subject": "Task A" }, "result": "Task #1 created" },
        { "toolName": "TaskUpdate", "args": { "taskId": "1", "status": "completed" } },
    ]);
    let result = normalize(&events);
    assert_eq!(result[0].status, TodoStatus::Completed);
}

#[test]
fn task_v2_stop_removes_task_from_list() {
    let events = json!([
        { "toolName": "TaskCreate", "args": { "subject": "Task A" }, "result": "Task #1 created" },
        { "toolName": "TaskCreate", "args": { "subject": "Task B" }, "result": "Task #2 created" },
        { "toolName": "TaskStop", "args": { "taskId": "1" } },
    ]);
    let result = normalize(&events);
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].content, "Task B");
}

#[test]
fn task_v2_handles_multiple_create_events() {
    let events = json!([
        { "toolName": "TaskCreate", "args": { "subject": "Alpha" }, "result": "Task #1 created" },
        { "toolName": "TaskCreate", "args": { "subject": "Beta" }, "result": "Task #2 created" },
        { "toolName": "TaskCreate", "args": { "subject": "Gamma" }, "result": "Task #3 created" },
    ]);
    let result = normalize(&events);
    assert_eq!(result.len(), 3);
    assert_eq!(
        result
            .iter()
            .map(|t| t.content.as_str())
            .collect::<Vec<_>>(),
        vec!["Alpha", "Beta", "Gamma"]
    );
}

#[test]
fn task_v2_returns_empty_for_empty_event_list() {
    assert!(normalize_task_events(&[]).is_empty());
}

#[test]
fn task_v2_mid_task_update_preserves_other_tasks() {
    let events = json!([
        { "toolName": "TaskCreate", "args": { "subject": "Task 1" }, "result": "Task #1 created" },
        { "toolName": "TaskCreate", "args": { "subject": "Task 2" }, "result": "Task #2 created" },
        { "toolName": "TaskUpdate", "args": { "taskId": "1", "status": "in_progress" } },
    ]);
    let result = normalize(&events);
    assert_eq!(result.len(), 2);
    assert_eq!(result[0].status, TodoStatus::InProgress);
    assert_eq!(result[1].status, TodoStatus::Pending);
}

#[test]
fn task_v2_update_for_unknown_task_id_creates_new_entry() {
    let events = json!([
        { "toolName": "TaskUpdate", "args": { "taskId": "99", "status": "in_progress", "subject": "Mystery Task" } },
    ]);
    let result = normalize(&events);
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].content, "Mystery Task");
    assert_eq!(result[0].status, TodoStatus::InProgress);
}

#[test]
fn task_v2_create_without_result_does_not_reuse_an_updated_id() {
    // The live stream carries no results, so the create's id is guessed. An
    // update for #2 came first; the next create is #3, not a second #2.
    let events = json!([
        { "toolName": "TaskUpdate", "args": { "taskId": "2", "subject": "Two" } },
        { "toolName": "TaskCreate", "args": { "subject": "Three" } },
        { "toolName": "TaskUpdate", "args": { "taskId": "2", "status": "completed" } },
        { "toolName": "TaskUpdate", "args": { "taskId": "3", "status": "in_progress" } },
    ]);
    assert_eq!(
        normalize(&events),
        vec![
            todo("Two", TodoStatus::Completed, "Two"),
            todo("Three", TodoStatus::InProgress, "Three"),
        ]
    );
}

#[test]
fn task_v2_create_for_an_id_already_updated_fills_in_that_row() {
    let events = json!([
        { "toolName": "TaskUpdate", "args": { "taskId": "1", "status": "in_progress" } },
        { "toolName": "TaskCreate", "args": { "subject": "Real", "activeForm": "Doing real" }, "result": "Task #1 created" },
    ]);
    assert_eq!(
        normalize(&events),
        vec![todo("Real", TodoStatus::InProgress, "Doing real")]
    );
}

#[test]
fn task_v2_update_for_unknown_task_keeps_its_active_form() {
    let events = json!([
        { "toolName": "TaskUpdate", "args": { "taskId": "4", "subject": "Ship", "activeForm": "Shipping" } },
    ]);
    assert_eq!(
        normalize(&events),
        vec![todo("Ship", TodoStatus::Pending, "Shipping")]
    );
}

#[test]
fn task_v2_deleted_status_removes_the_task() {
    let events = json!([
        { "toolName": "TaskCreate", "args": { "subject": "Only" } },
        { "toolName": "TaskUpdate", "args": { "taskId": "1", "status": "deleted" } },
    ]);
    assert!(normalize(&events).is_empty());
}

#[test]
fn task_v2_update_after_stop_brings_the_task_back() {
    let events = json!([
        { "toolName": "TaskCreate", "args": { "subject": "Retry" } },
        { "toolName": "TaskStop", "args": { "taskId": "1" } },
        { "toolName": "TaskUpdate", "args": { "taskId": "1", "status": "in_progress" } },
    ]);
    assert_eq!(
        normalize(&events),
        vec![todo("Retry", TodoStatus::InProgress, "Retry")]
    );
}
