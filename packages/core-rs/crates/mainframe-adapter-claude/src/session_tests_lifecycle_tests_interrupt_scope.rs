//! A Stop of the turn alone stops the tasks the turn waits on and leaves the
//! ones running apart from it; a Stop of everything stops both.
use super::*;

/// The tasks a turn started, as the CLI reports them. `moved` started in the
/// foreground and was moved to the background later.
fn start_tasks(s: &ClaudeSession) {
    let launch = json!({ "prompt": "watch", "run_in_background": true });
    {
        let state = s.state();
        let events = &state.task_events;
        events.capture_tool_use("use-launched", "Agent", Some(&launch));
        events.capture_tool_use("use-agent", "Agent", Some(&json!({ "prompt": "fix" })));
    }
    let tasks = [
        ("fg", "local_bash", Some(false)),
        ("bg", "local_bash", Some(true)),
        ("launched", "local_agent", None),
        ("agent", "local_agent", None),
        ("wf", "local_workflow", None),
        ("moved", "local_agent", Some(false)),
    ];
    for (task, task_type, backgrounded) in tasks {
        let mut event = json!({ "type": "system", "subtype": "task_started", "task_id": task,
            "tool_use_id": format!("use-{task}"), "task_type": task_type });
        if let Some(backgrounded) = backgrounded {
            event["is_backgrounded"] = json!(backgrounded);
        }
        emit(s, event);
    }
    emit(
        s,
        json!({ "type": "system", "subtype": "task_updated", "task_id": "moved",
            "patch": { "status": "running", "is_backgrounded": true } }),
    );
}

fn stopped_tasks(rx: &mut mpsc::Receiver<Vec<u8>>) -> Vec<String> {
    let mut stopped = Vec::new();
    while let Ok(bytes) = rx.try_recv() {
        let request = serde_json::from_slice::<Value>(&bytes).unwrap()["request"].clone();
        if request["subtype"] == "stop_task" {
            stopped.push(request["task_id"].as_str().unwrap().to_string());
        }
    }
    stopped.sort_unstable();
    stopped
}

#[tokio::test]
async fn a_stop_of_the_turn_leaves_the_tasks_running_apart_from_it() {
    let rows: [(&str, bool, &[&str]); 2] = [
        ("the turn", false, &["agent", "fg"]),
        (
            "everything",
            true,
            &["agent", "bg", "fg", "launched", "moved", "wf"],
        ),
    ];
    for (name, everything, expected) in rows {
        let s = session();
        let (_ctrl, mut rx) = with_stdin(&s);
        start_turn(&s);
        start_tasks(&s);
        if everything {
            s.interrupt().await.unwrap();
        } else {
            s.interrupt_foreground().await.unwrap();
        }
        assert_eq!(stopped_tasks(&mut rx), expected, "{name}");
    }
}
