//! Unified-exec terminal lifetime through the app-server's own event order: a
//! `commandExecution` with a PTY `processId` that outlives its turn completes
//! only when the process exits (`unified_exec::async_watcher`).
use super::*;
use crate::event_mapper::handle_notification;
use serde_json::json;
use std::sync::atomic::{AtomicUsize, Ordering};

#[derive(Default)]
struct Wakes(AtomicUsize);
impl SessionSink for Wakes {
    mainframe_adapter_api::forward_session_sink!(
        on_init,
        on_message,
        on_tool_result,
        on_permission,
        on_result,
        on_exit,
        on_error,
        on_compact,
        on_compact_start,
        on_context_usage,
        on_plan_file,
        on_skill_file,
        on_queued_processed,
        on_todo_update,
        on_pr_detected,
        on_cli_message,
        on_skill_loaded,
        on_subagent_child,
    );
    fn on_quiescent(&self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

fn turn(method: &'static str, id: &str) -> (&'static str, Value) {
    (
        method,
        json!({"threadId": "parent", "turn": {"id": id, "status": "completed", "items": []}}),
    )
}

fn exec(
    method: &'static str,
    turn: &str,
    status: &str,
    process: Option<&str>,
) -> (&'static str, Value) {
    (
        method,
        json!({"threadId": "parent", "turnId": turn, "item": {
            "type": "commandExecution", "id": "call_exec", "command": "cargo test",
            "commandActions": [], "cwd": "/repo", "status": status,
            "processId": process, "aggregatedOutput": null, "exitCode": null,
        }}),
    )
}

/// Quiescence for the queue, and for the work, after `events`.
fn feed(
    state: &mut CodexSessionState,
    sink: &Arc<dyn SessionSink>,
    events: &[(&'static str, Value)],
) -> (InputQuiescence, InputQuiescence) {
    for (method, params) in events {
        handle_notification(method, params, sink, state);
    }
    (state.input_quiescence(), state.work_quiescence())
}

#[test]
fn a_terminal_outliving_its_turn_keeps_the_work_busy_through_the_follow_up_turn() {
    use InputQuiescence::{Busy, Quiet};
    let wakes = Arc::new(Wakes::default());
    let sink: Arc<dyn SessionSink> = wakes.clone();
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    // The command yields with its process still running; the turn ends.
    let after_turn = feed(
        &mut state,
        &sink,
        &[
            turn("turn/started", "t1"),
            exec("item/started", "t1", "inProgress", Some("42")),
            turn("turn/completed", "t1"),
        ],
    );
    // A queued prompt may go; the delegated work is not done.
    assert_eq!(after_turn, (Quiet, Busy));

    // The model looks again in a follow-up turn, and the process exits in it.
    assert_eq!(
        feed(&mut state, &sink, &[turn("turn/started", "t2")]),
        (Busy, Busy)
    );
    let wakes_before = wakes.0.load(Ordering::SeqCst);
    assert_eq!(
        feed(
            &mut state,
            &sink,
            &[exec("item/completed", "t1", "completed", Some("42"))]
        ),
        (Busy, Busy)
    );
    assert_eq!(wakes.0.load(Ordering::SeqCst), wakes_before);
    assert_eq!(
        feed(&mut state, &sink, &[turn("turn/completed", "t2")]),
        (Quiet, Quiet)
    );
}

#[test]
fn a_terminal_exiting_after_the_turn_wakes_once_it_is_the_last_work() {
    use InputQuiescence::Quiet;
    let wakes = Arc::new(Wakes::default());
    let sink: Arc<dyn SessionSink> = wakes.clone();
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    feed(
        &mut state,
        &sink,
        &[
            turn("turn/started", "t1"),
            exec("item/started", "t1", "inProgress", Some("42")),
            turn("turn/completed", "t1"),
        ],
    );
    let wakes_before = wakes.0.load(Ordering::SeqCst);
    assert_eq!(
        feed(
            &mut state,
            &sink,
            &[exec("item/completed", "t1", "completed", Some("42"))]
        ),
        (Quiet, Quiet)
    );
    assert_eq!(wakes.0.load(Ordering::SeqCst), wakes_before + 1);
}

#[test]
fn a_command_without_a_terminal_or_finished_in_its_turn_leaves_nothing_live() {
    use InputQuiescence::Quiet;
    let sink: Arc<dyn SessionSink> = Arc::new(Wakes::default());
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    let quiet = feed(
        &mut state,
        &sink,
        &[
            turn("turn/started", "t1"),
            exec("item/started", "t1", "inProgress", None),
            exec("item/completed", "t1", "completed", None),
            turn("turn/started", "t2"),
            exec("item/started", "t2", "inProgress", Some("7")),
            exec("item/completed", "t2", "completed", Some("7")),
            turn("turn/completed", "t2"),
        ],
    );
    assert_eq!(quiet, (Quiet, Quiet));
    assert!(state.live_terminals.is_empty());
}
