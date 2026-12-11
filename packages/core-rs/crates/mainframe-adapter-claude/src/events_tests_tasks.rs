//! Background tasks, the todo list, and which call a resumed agent's records
//! belong to.

use super::*;
use mainframe_types::background_task::{
    BackgroundTaskStatus as Status, BackgroundWorkKind as Kind,
};

fn task(subtype: &str, fields: Value) -> Value {
    let event = json!({
        "type": "system", "subtype": subtype, "task_id": "task-1", "tool_use_id": "tu-1",
        "description": "sleep 5", "session_id": "vendor-session"
    });
    with(event, fields)
}

#[tokio::test]
async fn a_background_task_is_tracked_under_the_mainframe_chat_until_it_ends() {
    let failed = "<task-notification>\n<task-id>task-1</task-id>\n<status>failed</status>\n<summary>Exited with code 4</summary>\n</task-notification>";
    let command = json!({"type": "user", "isSynthetic": true, "message": {"content": failed}});
    #[rustfmt::skip]
    let cases = [
        (Value::Null, Kind::Other, None, Status::Running),
        (json!("local_agent"), Kind::Agent, Some(task("task_updated", json!({"status": "running", "patch": {"status": "failed"}}))), Status::Failed),
        (json!("local_bash"), Kind::Bash, Some(task("task_notification", json!({"status": "completed", "summary": "Done"}))), Status::Completed),
        (json!("local_bash"), Kind::Bash, Some(command), Status::Failed),
    ];
    for (task_type, kind, end, status) in cases {
        let tracker = Arc::new(BackgroundTaskTracker::new());
        let session = session_at("/tmp", tracker.clone());
        let sink = RecordingSink::default();
        feed(&session, &sink, task("init", json!({})));
        assert_eq!(session.chat_id(), "vendor-session");
        assert_eq!(session.mainframe_chat_id(), CHAT);
        for id in [Value::Null, json!(""), json!(42)] {
            let nameless = task("task_started", json!({"task_id": id}));
            feed(&session, &sink, nameless);
        }
        assert!(tracker.list(CHAT).is_empty(), "a task needs an id");
        let started = task("task_started", json!({"task_type": task_type}));
        feed(&session, &sink, started);
        if let Some(end) = end {
            feed(&session, &sink, end);
        }
        let tasks = tracker.list(CHAT);
        let tracked: Vec<_> = tasks.iter().map(|t| (t.kind, t.status)).collect();
        assert_eq!(tracked, [(kind, status)], "{task_type}");
        assert!(tracker.list("vendor-session").is_empty());
    }
}

#[test]
fn the_todo_list_follows_task_calls_until_a_todo_write_replaces_it() {
    let create = ("TaskCreate", json!({"subject": "Ship"}));
    let delete = ("TaskUpdate", json!({"taskId": "1", "status": "deleted"}));
    let written = json!([{"content": "Write", "status": "pending", "activeForm": "Writing"}]);
    let write = ("TodoWrite", json!({"todos": written}));
    let stop = ("TaskStop", json!({"taskId": "bg-1"}));
    for (case, calls, expected) in [
        (
            "the last task deleted",
            vec![create.clone(), delete.clone()],
            vec![vec!["Ship"], vec![]],
        ),
        ("an unknown task stopped", vec![stop], vec![]),
        (
            "a newer list kept",
            vec![create, write, delete],
            vec![vec!["Ship"], vec!["Write"]],
        ),
    ] {
        let calls = calls.into_iter().enumerate();
        let sink = run(calls.map(|(index, (name, input))| {
            assistant(json!([tool(&format!("tu_{index}"), name, input)]))
        }));
        let published = sink.all("on_todo_update");
        let contents = published.iter().map(|todos| {
            let todos = todos.as_array().unwrap().iter();
            todos.map(|todo| &todo["content"]).collect::<Vec<_>>()
        });
        assert_eq!(contents.collect::<Vec<_>>(), expected, "{case}");
    }
}

/// The CLI keeps stamping a resumed agent's records with the first launch
/// call. They belong to the round that last started, even once it finished.
#[test]
fn a_resumed_agents_records_go_to_its_latest_round() {
    let round = |subtype, call| {
        let fields =
            json!({"tool_use_id": call, "task_type": "local_agent", "status": "completed"});
        task(subtype, fields)
    };
    let record = |uuid, agent, parent| {
        ["assistant", "user"].map(|kind| {
            json!({
                "type": kind, "uuid": format!("{uuid} {kind}"), "agent_id": agent,
                "parent_tool_use_id": parent,
                "message": {"role": kind, "content": [{"type": "text", "text": "Step"}]}
            })
        })
    };
    let mut events = vec![
        round("task_started", "launch"),
        round("task_started", "first"),
    ];
    events.extend(record("running", "task-1", "launch"));
    events.push(round("task_notification", "launch"));
    events.push(round("task_notification", "first"));
    events.extend(record("late", "task-1", "launch"));
    events.push(round("task_started", "second"));
    events.push(round("task_notification", "first"));
    events.extend(record("another agent's", "original-agent", "launch"));
    events.extend(record("another call's", "task-1", "other-launch"));
    events.extend(record("current", "task-1", "launch"));

    let records = run(events).all("on_subagent_record");
    let expected = [
        ("first", "running"),
        ("first", "late"),
        ("launch", "another agent's"),
        ("other-launch", "another call's"),
        ("second", "current"),
    ];
    let expected = expected.iter().flat_map(|(parent, uuid)| {
        ["assistant", "user"].map(|kind| json!([parent, format!("{uuid} {kind}")]))
    });
    let received = records.iter().map(|r| json!([r["parent"], r["uuid"]]));
    assert_eq!(received.collect::<Vec<_>>(), expected.collect::<Vec<_>>());
}
