//! What a live notification says ended (`MessageMetadata::ended_tasks`), and
//! where its wake goes.
use mainframe_types::acp::extensions::{CompletionKind, CompletionStatus, TurnCompletion};
use mainframe_types::transcript_presentation::PresentationState;
use serde_json::{Value, json};

use super::support::*;

pub(super) const SESSION: &str = "provider-session";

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

pub(super) fn task_started(task: &str, call: &str) -> Value {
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

/// A task's end as CLI 2.1.358 streams it: a system event, and no `user` line when it wakes an idle agent.
pub(super) fn task_ended(task: &str, call: &str, summary: &str) -> Value {
    json!({"type":"system","subtype":"task_notification","session_id":SESSION,"uuid":format!("end-{task}"),
        "task_id":task,"tool_use_id":call,"status":"completed","summary":summary})
}

/// The line that says a notification was taken into the running turn.
fn taken_in(task: &str, call: &str) -> Value {
    json!({"type":"user","session_id":SESSION,"isReplay":true,"origin":{"kind":"task-notification"},
        "uuid":format!("in-{task}"),"message":{"content":format!("<task-notification><task-id>{task}</task-id>\
        <tool-use-id>{call}</tool-use-id><status>completed</status><summary>{task} done</summary></task-notification>")}})
}

pub(super) fn init() -> Value {
    json!({"type":"system","subtype":"init","session_id":SESSION})
}

/// What woke the agent for each message, and which of them share a provider turn.
pub(super) fn wakes(
    events: impl IntoIterator<Item = Value>,
) -> (Vec<Option<String>>, Vec<Option<String>>) {
    let session = session();
    let sink = RecordingSink::default();
    for event in events {
        feed(&session, &sink, event);
    }
    let events = sink.prompt_events.lock().unwrap().clone();
    let groups = sink.prompt_groups.lock().unwrap().clone();
    (events, groups)
}

pub(super) fn said(event: &str) -> Option<String> {
    Some(event.to_string())
}

#[tokio::test]
async fn each_notification_that_comes_as_a_system_event_alone_wakes_a_turn_of_its_own() {
    let (events, groups) = wakes([
        task_ended("t1", "c1", "Tests passed"),
        init(),
        assistant("a1", "a1", json!("tool_use")),
        assistant("a2", "a2", json!("end_turn")),
        result(),
        task_ended("t2", "c2", "Build passed"),
        init(),
        // It ends before the woken turn has said anything: it waits for the turn after.
        task_ended("t3", "c3", "Lint passed"),
        assistant("b1", "b1", json!("end_turn")),
        result(),
        init(),
        assistant("c1", "c1", json!("end_turn")),
        result(),
    ]);
    assert_eq!(
        events,
        [
            said("Tests passed"),
            said("Tests passed"),
            said("Build passed"),
            said("Lint passed")
        ]
    );
    assert_eq!(groups[0], groups[1]);
    assert_ne!(groups[1], groups[2]);
    assert_ne!(groups[2], groups[3]);
}

#[tokio::test]
async fn a_notification_taken_into_the_running_turn_neither_splits_it_nor_wakes_another() {
    let (events, groups) = wakes([
        task_ended("t1", "c1", "Tests passed"),
        init(),
        assistant("a1", "a1", json!("tool_use")),
        task_ended("t2", "c2", "Build passed"),
        taken_in("t2", "c2"),
        assistant("a2", "a2", json!("tool_use")),
        task_ended("t3", "c3", "Lint passed"),
        assistant("a3", "a3", json!("end_turn")),
        result(),
        init(),
        assistant("b1", "b1", json!("end_turn")),
        result(),
    ]);
    assert_eq!(
        events,
        [
            said("Tests passed"),
            said("Tests passed"),
            said("Tests passed"),
            said("Lint passed")
        ]
    );
    assert_eq!(groups[0], groups[2]);
    assert_ne!(groups[2], groups[3]);
}

#[tokio::test]
async fn a_foreground_tasks_end_wakes_nothing() {
    let started = |backgrounded: bool| {
        let mut event = task_started("t1", "c1");
        event["is_backgrounded"] = json!(backgrounded);
        event
    };
    let moved = json!({"type":"system","subtype":"task_updated","session_id":SESSION,"task_id":"t1",
        "patch":{"is_backgrounded":true}});
    for (name, before, expected) in [
        ("foreground", vec![started(false)], None),
        ("background", vec![started(true)], said("Agent done")),
        ("moved", vec![started(false), moved], said("Agent done")),
    ] {
        let turn = [
            task_ended("t1", "c1", "Agent done"),
            assistant("a2", "a2", json!("end_turn")),
            result(),
            init(),
            assistant("b1", "b1", json!("end_turn")),
        ];
        let first = [prompt("p1"), assistant("a1", "a1", json!("tool_use"))];
        let (events, _) = wakes(first.into_iter().chain(before).chain(turn));
        assert_eq!(events, [None, None, expected], "{name}");
    }
}
