use super::*;
use serde_json::json;

fn todo(content: &str, status: TodoStatus, active_form: &str) -> TodoItem {
    TodoItem {
        content: content.to_string(),
        status,
        active_form: active_form.to_string(),
        priority: None,
    }
}

fn create(subject: &str, id: Option<u32>) -> Value {
    let mut event = json!({ "toolName": "TaskCreate", "args": { "subject": subject } });
    if let Some(id) = id {
        event["result"] = json!(format!("Task #{id} created"));
    }
    event
}

fn update(id: &str, args: Value) -> Value {
    let mut args = args;
    args["taskId"] = json!(id);
    json!({ "toolName": "TaskUpdate", "args": args })
}

fn stop(id: &str) -> Value {
    json!({ "toolName": "TaskStop", "args": { "taskId": id } })
}

#[test]
fn task_events_fold_into_the_todo_list() {
    use TodoStatus::{Completed, InProgress, Pending};
    let in_progress = || json!({ "status": "in_progress" });
    let cases: Vec<(&str, Vec<Value>, Vec<TodoItem>)> = vec![
        ("empty", vec![], vec![]),
        (
            "create keeps active form",
            vec![
                json!({ "toolName": "TaskCreate", "args": { "subject": "Write tests", "activeForm": "Writing tests" }, "result": "Task #1 created" }),
            ],
            vec![todo("Write tests", Pending, "Writing tests")],
        ),
        (
            "creates keep order",
            vec![
                create("Alpha", Some(1)),
                create("Beta", Some(2)),
                create("Gamma", Some(3)),
            ],
            vec![
                todo("Alpha", Pending, "Alpha"),
                todo("Beta", Pending, "Beta"),
                todo("Gamma", Pending, "Gamma"),
            ],
        ),
        (
            "update changes only its task",
            vec![
                create("Task 1", Some(1)),
                create("Task 2", Some(2)),
                update("1", in_progress()),
            ],
            vec![
                todo("Task 1", InProgress, "Task 1"),
                todo("Task 2", Pending, "Task 2"),
            ],
        ),
        (
            "stop removes",
            vec![
                create("Task A", Some(1)),
                create("Task B", Some(2)),
                stop("1"),
            ],
            vec![todo("Task B", Pending, "Task B")],
        ),
        (
            "deleted status removes",
            vec![
                create("Only", None),
                update("1", json!({ "status": "deleted" })),
            ],
            vec![],
        ),
        (
            "update after stop brings it back",
            vec![create("Retry", None), stop("1"), update("1", in_progress())],
            vec![todo("Retry", InProgress, "Retry")],
        ),
        (
            "update for unknown id creates it",
            vec![update(
                "99",
                json!({ "status": "in_progress", "subject": "Mystery" }),
            )],
            vec![todo("Mystery", InProgress, "Mystery")],
        ),
        (
            "unknown id keeps its active form",
            vec![update(
                "4",
                json!({ "subject": "Ship", "activeForm": "Shipping" }),
            )],
            vec![todo("Ship", Pending, "Shipping")],
        ),
        (
            // The live stream has no results, so a create's id is guessed past any updated id.
            "create without result skips an updated id",
            vec![
                update("2", json!({ "subject": "Two" })),
                create("Three", None),
                update("2", json!({ "status": "completed" })),
                update("3", in_progress()),
            ],
            vec![
                todo("Two", Completed, "Two"),
                todo("Three", InProgress, "Three"),
            ],
        ),
        (
            "create fills in an already updated row",
            vec![
                update("1", in_progress()),
                json!({ "toolName": "TaskCreate", "args": { "subject": "Real", "activeForm": "Doing real" }, "result": "Task #1 created" }),
            ],
            vec![todo("Real", InProgress, "Doing real")],
        ),
    ];
    for (case, events, expected) in cases {
        assert_eq!(normalize_task_events(&events), expected, "{case}");
    }
}
