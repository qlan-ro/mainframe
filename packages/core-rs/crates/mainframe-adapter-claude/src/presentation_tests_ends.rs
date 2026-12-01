//! What a live notification says ended (`MessageMetadata::ended_tasks`), and
//! where its wake goes.
use mainframe_types::acp::extensions::{CompletionKind, CompletionStatus, TurnCompletion};
use mainframe_types::transcript_presentation::PresentationState;
use serde_json::{Value, json};

use super::support::*;

const SESSION: &str = "provider-session";

fn prompt(id: &str) -> Value {
    json!({"type":"user","session_id":SESSION,"promptId":id,"message":{"content":"Go"}})
}

fn notification(body: &str) -> Value {
    json!({"type":"user","session_id":SESSION,"isSynthetic":true,"origin":{"kind":"task-notification"},
        "promptId":"task-prompt","message":{"content":format!("<task-notification>{body}</task-notification>")}})
}

/// An assistant message that starts `call` as a background command.
fn launch(id: &str, call: &str) -> Value {
    json!({"type":"assistant","session_id":SESSION,"uuid":id,"message":{"id":id,"stop_reason":"tool_use",
        "content":[{"type":"tool_use","id":call,"name":"Bash","input":{"command":"npm run dev",
        "description":"Start the dev server","run_in_background":true}}]}})
}

fn task_started(task: &str, call: &str) -> Value {
    json!({"type":"system","subtype":"task_started","session_id":SESSION,"task_id":task,
        "tool_use_id":call,"description":"Start the dev server","task_type":"local_bash"})
}

fn command_end(status: CompletionStatus) -> TurnCompletion {
    TurnCompletion {
        kind: Some(CompletionKind::Command),
        label: Some("Start the dev server".into()),
        ..TurnCompletion::new("toolu_bg", status)
    }
}

#[test]
fn a_live_notifications_reply_names_the_call_whose_work_ended() {
    let session = session();
    let sink = RecordingSink::default();
    feed(&session, &sink, assistant("first", "a1", json!("end_turn")));
    feed(&session, &sink, result());
    feed(
        &session,
        &sink,
        notification(
            "<tool-use-id>toolu_bg</tool-use-id><status>failed</status><summary>Build failed</summary>",
        ),
    );
    feed(
        &session,
        &sink,
        assistant("second", "a2", json!("end_turn")),
    );
    feed(&session, &sink, result());
    let ended = vec![TurnCompletion::new("toolu_bg", CompletionStatus::Failed)];
    assert_eq!(*sink.prompt_tasks.lock().unwrap(), vec![Vec::new(), ended]);
}

#[tokio::test]
async fn a_background_commands_notification_by_task_id_resolves_through_task_started() {
    for system_first in [false, true] {
        let session = session();
        let sink = RecordingSink::default();
        feed(&session, &sink, launch("a1", "toolu_bg"));
        feed(&session, &sink, task_started("task-2", "toolu_bg"));
        feed(&session, &sink, assistant("done", "a2", json!("end_turn")));
        feed(&session, &sink, result());
        if system_first {
            // The CLI's own task event can drop the running task before the prompt comes.
            feed(
                &session,
                &sink,
                json!({"type":"system","subtype":"task_notification","session_id":SESSION,
                    "task_id":"task-2","status":"failed"}),
            );
        }
        // The fixture shape of a background command's notification: no `<tool-use-id>`.
        feed(
            &session,
            &sink,
            notification(
                "\n<task-id>task-2</task-id>\n<status>failed</status>\n<summary>Exited with code 4</summary>\n",
            ),
        );
        feed(&session, &sink, assistant("woke", "h1", json!("end_turn")));
        let tasks = sink.prompt_tasks.lock().unwrap();
        assert_eq!(
            tasks.last(),
            Some(&vec![command_end(CompletionStatus::Failed)]),
            "system event first: {system_first}"
        );
    }
}

#[tokio::test]
async fn a_notification_inside_a_running_turn_ends_work_and_wakes_the_turn_after() {
    let session = session();
    let sink = RecordingSink::default();
    feed(&session, &sink, prompt("p1"));
    feed(&session, &sink, launch("a1", "toolu_bg"));
    feed(&session, &sink, task_started("task-2", "toolu_bg"));
    feed(
        &session,
        &sink,
        notification(
            "<task-id>task-2</task-id><status>completed</status><summary>Server ready</summary>",
        ),
    );
    feed(&session, &sink, assistant("a2", "a2", json!("end_turn")));
    // The turn goes on through it: not invalidated, one group, no event.
    assert!(
        sink.updates
            .lock()
            .unwrap()
            .iter()
            .all(|update| update.presentation.state != PresentationState::Invalid)
    );
    feed(&session, &sink, result());
    feed(&session, &sink, assistant("f1", "f1", json!("end_turn")));
    feed(&session, &sink, result());
    let groups = sink.prompt_groups.lock().unwrap().clone();
    let events = sink.prompt_events.lock().unwrap().clone();
    let tasks = sink.prompt_tasks.lock().unwrap().clone();
    assert_eq!(groups[0], groups[1]);
    assert_ne!(groups[2], groups[1]);
    assert_eq!(events, [None, None, Some("Server ready".to_string())]);
    let ended = vec![command_end(CompletionStatus::Completed)];
    assert_eq!(tasks, [Vec::new(), ended.clone(), ended]);
}
