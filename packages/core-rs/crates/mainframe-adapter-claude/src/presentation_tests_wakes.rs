//! Which turn a waiting notification wakes, when the CLI has more than one
//! thing to answer or nothing at all.
use mainframe_types::acp::extensions::{CompletionStatus, TurnCompletion};
use serde_json::{Value, json};

use super::ends::{SESSION, init, said, task_ended, task_started, wakes};
use super::support::*;

/// A typed prompt, as the CLI echoes it once it takes it.
fn typed() -> Value {
    json!({"type":"user","session_id":SESSION,"uuid":"typed","isReplay":true,"message":{"content":"Go"}})
}

fn idle() -> Value {
    json!({"type":"system","subtype":"session_state_changed","session_id":SESSION,"state":"idle"})
}

fn streaming(id: &str) -> Value {
    json!({"type":"stream_event","session_id":SESSION,"event":{"type":"message_start","message":{"id":id}}})
}

fn t1() -> Value {
    task_ended("t1", "c1", "Tests passed")
}

fn t2() -> Value {
    task_ended("t2", "c2", "Build passed")
}

/// A turn that says `id`.
fn turn(id: &str) -> Vec<Value> {
    vec![init(), assistant(id, id, json!("end_turn")), result()]
}

#[tokio::test]
async fn a_waiting_notification_keeps_its_turn_until_the_cli_says_it_is_idle() {
    let says = |id: &str| assistant(id, id, json!("end_turn"));
    let cases = [
        (
            "two end while idle",
            [vec![t1(), t2()], turn("a"), turn("b")].concat(),
            vec![said("Tests passed"), said("Build passed")],
        ),
        (
            "a typed prompt runs first",
            [
                vec![init(), says("a"), t1(), result()],
                vec![init(), typed(), says("b"), result()],
                turn("c"),
            ]
            .concat(),
            vec![None, None, said("Tests passed")],
        ),
        (
            "a typed prompt is echoed once its turn streams",
            [
                vec![init(), says("a"), t1(), result()],
                vec![init(), streaming("b"), typed(), says("b"), result()],
                turn("c"),
            ]
            .concat(),
            vec![None, None, said("Tests passed")],
        ),
        (
            "nothing answers it",
            [
                vec![init(), says("a"), t1(), t2(), result(), idle()],
                turn("b"),
                turn("c"),
            ]
            .concat(),
            vec![None, None, None],
        ),
    ];
    let (woke, expected): (Vec<_>, Vec<_>) = cases
        .into_iter()
        .map(|(name, events, expected)| ((name, wakes(events).0), (name, expected)))
        .unzip();
    assert_eq!(woke, expected);
}

#[tokio::test]
async fn a_sub_agents_own_task_wakes_nothing() {
    let mut started = task_started("t1", "c1");
    started["parent_task_id"] = json!("agent-1");
    let events = [vec![started, t1()], turn("a"), turn("b")].concat();
    assert_eq!(wakes(events).0, [None, None]);
}

#[tokio::test]
async fn a_turn_that_said_nothing_leaves_its_end_to_the_next_wake() {
    let session = session();
    let sink = RecordingSink::default();
    let events = [
        vec![t1(), t2(), init(), result()],
        turn("a"),
        vec![task_ended("t3", "c3", "Lint passed")],
        turn("b"),
    ]
    .concat();
    for event in events {
        feed(&session, &sink, event);
    }
    let end = |call: &str| TurnCompletion::new(call, CompletionStatus::Completed);
    assert_eq!(
        *sink.prompt_tasks.lock().unwrap(),
        [vec![end("c1"), end("c2")], vec![end("c3")]]
    );
    assert_eq!(
        *sink.prompt_events.lock().unwrap(),
        [said("Build passed"), said("Lint passed")]
    );
}

/// Stopping a command starts no turn, so the next one is the other task's.
#[tokio::test]
async fn a_command_stopped_while_idle_leaves_the_next_wake_to_the_task_that_ends() {
    let session = session();
    let sink = RecordingSink::default();
    let (stdin, mut control) = crate::session_control::StdinTx::channel(8);
    session.set_stdin_for_test(Some(stdin));
    for event in [task_started("t1", "c1"), task_started("t2", "c2")] {
        feed(&session, &sink, event);
    }
    let stops = session.stop_background_task("t1".into());
    let goes_on = async {
        let request: Value = serde_json::from_slice(&control.recv().await.unwrap()).unwrap();
        for event in [vec![t1(), t2()], turn("a")].concat() {
            feed(&session, &sink, event);
        }
        let id = request["request_id"].as_str().unwrap();
        let answer = json!({"request_id": id, "subtype": "success", "response": {}});
        session.control.resolve(id, Some(answer));
    };
    tokio::join!(stops, goes_on).0.unwrap();
    assert_eq!(*sink.prompt_events.lock().unwrap(), [said("Build passed")]);
}
