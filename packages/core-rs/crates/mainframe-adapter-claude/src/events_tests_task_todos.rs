use super::*;

fn task_call(id: &str, name: &str, input: Value) -> Value {
    serde_json::json!({ "type": "assistant", "message": { "content": [
        { "type": "tool_use", "id": id, "name": name, "input": input }
    ] } })
}

#[test]
fn deleting_the_last_task_publishes_an_empty_list() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        task_call(
            "tu_1",
            "TaskCreate",
            serde_json::json!({ "subject": "Ship" }),
        ),
    );
    feed(
        &s,
        &sink,
        task_call(
            "tu_2",
            "TaskUpdate",
            serde_json::json!({ "taskId": "1", "status": "deleted" }),
        ),
    );
    let todos = &sink.r().todos;
    assert_eq!(todos.len(), 2);
    assert_eq!(todos[0].len(), 1);
    assert!(todos[1].is_empty());
}

#[test]
fn task_stop_for_an_unknown_task_publishes_nothing() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        task_call("tu_1", "TaskStop", serde_json::json!({ "taskId": "bg-1" })),
    );
    assert!(sink.r().todos.is_empty());
}

#[test]
fn deleting_the_last_task_keeps_a_newer_todo_write_list() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        task_call(
            "tu_1",
            "TaskCreate",
            serde_json::json!({ "subject": "Ship" }),
        ),
    );
    let todos =
        serde_json::json!([{ "content": "Write", "status": "pending", "activeForm": "Writing" }]);
    feed(
        &s,
        &sink,
        task_call("tu_2", "TodoWrite", serde_json::json!({ "todos": todos })),
    );
    feed(
        &s,
        &sink,
        task_call(
            "tu_3",
            "TaskUpdate",
            serde_json::json!({ "taskId": "1", "status": "deleted" }),
        ),
    );
    let published = &sink.r().todos;
    assert_eq!(published.len(), 2);
    assert_eq!(published[1][0].content, "Write");
}
