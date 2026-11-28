use super::*;
use crate::event_mapper::handle_notification;
use crate::session_state::SubAgentCard;
use mainframe_types::adapter::SessionResult;
use serde_json::json;
use std::sync::atomic::{AtomicUsize, Ordering};

#[derive(Default)]
struct Counts {
    results: AtomicUsize,
    wakes: AtomicUsize,
}
impl SessionSink for Counts {
    mainframe_adapter_api::forward_session_sink!(
        on_init,
        on_message,
        on_tool_result,
        on_permission,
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
    fn on_result(&self, _data: SessionResult) {
        self.results.fetch_add(1, Ordering::SeqCst);
    }
    fn on_quiescent(&self) {
        self.wakes.fetch_add(1, Ordering::SeqCst);
    }
}

fn state_with_child() -> CodexSessionState {
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    state.sub_agent_cards.insert(
        "child".into(),
        SubAgentCard {
            card_id: "call_1".into(),
            title: "Helper".into(),
            open: true,
            resolved: false,
            last_message: None,
        },
    );
    state
}

fn started(thread: &str, turn: &str) -> (&'static str, Value) {
    (
        "turn/started",
        json!({"threadId": thread, "turn": {"id": turn}}),
    )
}
fn completed(thread: &str, turn: &str) -> (&'static str, Value) {
    (
        "turn/completed",
        json!({"threadId": thread, "turn": {"id": turn, "status": "completed", "items": []}}),
    )
}
fn status(thread: &str, kind: &str) -> (&'static str, Value) {
    (
        "thread/status/changed",
        json!({"threadId": thread, "status": {"type": kind, "activeFlags": []}}),
    )
}

fn feed(
    state: &mut CodexSessionState,
    sink: &Arc<dyn SessionSink>,
    events: &[(&str, Value)],
) -> InputQuiescence {
    for (method, params) in events {
        handle_notification(method, params, sink, state);
    }
    state.input_quiescence()
}

#[test]
fn parent_turn_end_waits_for_a_child_that_is_still_working() {
    let counts = Arc::new(Counts::default());
    let sink: Arc<dyn SessionSink> = counts.clone();
    let mut state = state_with_child();
    feed(
        &mut state,
        &sink,
        &[started("parent", "p1"), started("child", "c1")],
    );
    // The parent's result goes out, but the child still runs.
    assert_eq!(
        feed(&mut state, &sink, &[completed("parent", "p1")]),
        InputQuiescence::Busy
    );
    assert_eq!(counts.results.load(Ordering::SeqCst), 1);
    assert_eq!(counts.wakes.load(Ordering::SeqCst), 0);
    assert_eq!(
        feed(&mut state, &sink, &[completed("child", "c1")]),
        InputQuiescence::Quiet
    );
    assert_eq!(counts.wakes.load(Ordering::SeqCst), 1);
}

#[test]
fn plain_parent_turn_end_is_quiet() {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    let mut state = state_with_child();
    assert_eq!(
        feed(&mut state, &sink, &[started("parent", "p1")]),
        InputQuiescence::Busy
    );
    assert_eq!(
        feed(&mut state, &sink, &[completed("parent", "p1")]),
        InputQuiescence::Quiet
    );
}

#[test]
fn child_thread_status_and_close_settle_child_work() {
    let counts = Arc::new(Counts::default());
    let sink: Arc<dyn SessionSink> = counts.clone();
    let mut state = state_with_child();
    assert_eq!(
        feed(&mut state, &sink, &[status("child", "active")]),
        InputQuiescence::Busy
    );
    assert_eq!(
        feed(&mut state, &sink, &[status("child", "idle")]),
        InputQuiescence::Quiet
    );
    feed(&mut state, &sink, &[status("child", "active")]);
    let closed = ("thread/closed", json!({"threadId": "child"}));
    assert_eq!(feed(&mut state, &sink, &[closed]), InputQuiescence::Quiet);
    assert_eq!(counts.wakes.load(Ordering::SeqCst), 2);
}

#[test]
fn unknown_threads_do_not_hold_the_queue() {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    let mut state = state_with_child();
    assert_eq!(
        feed(&mut state, &sink, &[status("stranger", "active")]),
        InputQuiescence::Quiet
    );
}

fn card_opened(child: &str) -> (&'static str, Value) {
    (
        "item/completed",
        json!({
            "threadId": "parent",
            "item": {"type": "subAgentActivity", "id": "call_2", "kind": "started", "agentThreadId": child},
        }),
    )
}

#[test]
fn child_that_starts_before_its_card_is_counted_once_the_card_opens() {
    let counts = Arc::new(Counts::default());
    let sink: Arc<dyn SessionSink> = counts.clone();
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    feed(&mut state, &sink, &[started("parent", "p1")]);
    // The child's turn starts before the parent's item names it.
    feed(
        &mut state,
        &sink,
        &[started("early", "c1"), card_opened("early")],
    );
    assert_eq!(
        feed(&mut state, &sink, &[completed("parent", "p1")]),
        InputQuiescence::Busy
    );
    assert_eq!(counts.wakes.load(Ordering::SeqCst), 0);
    assert_eq!(
        feed(&mut state, &sink, &[completed("early", "c1")]),
        InputQuiescence::Quiet
    );
    assert_eq!(counts.wakes.load(Ordering::SeqCst), 1);
}

#[test]
fn child_that_settles_before_its_card_opens_does_not_hold() {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    feed(
        &mut state,
        &sink,
        &[started("quick", "c1"), status("quick", "idle")],
    );
    assert_eq!(
        feed(&mut state, &sink, &[card_opened("quick")]),
        InputQuiescence::Quiet
    );
}

#[test]
fn process_exit_clears_child_work() {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    let mut state = state_with_child();
    feed(&mut state, &sink, &[started("child", "c1")]);
    assert_eq!(state.input_quiescence(), InputQuiescence::Busy);
    state.clear_transient();
    assert_eq!(state.input_quiescence(), InputQuiescence::Quiet);
}

#[test]
fn the_65th_unknown_thread_is_busy_once_adopted_until_its_status_is_read() {
    let counts = Arc::new(Counts::default());
    let sink: Arc<dyn SessionSink> = counts.clone();
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    let strangers: Vec<_> = (0..64).map(|n| started(&format!("t{n}"), "x")).collect();
    feed(&mut state, &sink, &strangers);
    // The record is full: the 65th thread's start is not kept.
    feed(
        &mut state,
        &sink,
        &[started("late", "c1"), card_opened("late")],
    );
    assert_eq!(state.input_quiescence(), InputQuiescence::Busy);
    assert_eq!(state.children_to_reconcile, ["late"]);

    // The server says it is still working, then that it finished.
    reconcile("late", Some("active"), &sink, &mut state);
    assert_eq!(state.input_quiescence(), InputQuiescence::Busy);
    reconcile("late", Some("idle"), &sink, &mut state);
    assert_eq!(state.input_quiescence(), InputQuiescence::Quiet);
    assert_eq!(counts.wakes.load(Ordering::SeqCst), 1);
}

#[test]
fn adoption_without_an_overflow_asks_for_nothing() {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    assert_eq!(
        feed(&mut state, &sink, &[card_opened("quiet")]),
        InputQuiescence::Quiet
    );
    assert!(state.children_to_reconcile.is_empty());
}
