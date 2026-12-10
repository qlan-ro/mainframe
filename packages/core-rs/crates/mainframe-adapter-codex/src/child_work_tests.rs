use super::*;
use crate::event_mapper::handle_notification;
use InputQuiescence::{Busy, Quiet};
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

type Event = (&'static str, Value);

/// The state of the session whose thread is `parent`, fed app-server events.
struct Parent {
    state: CodexSessionState,
    counts: Arc<Counts>,
}

impl Parent {
    fn new() -> Self {
        let state = CodexSessionState {
            thread_id: Some("parent".into()),
            ..Default::default()
        };
        Self {
            state,
            counts: Arc::default(),
        }
    }
    fn feed(&mut self, events: &[Event]) -> InputQuiescence {
        let sink: Arc<dyn SessionSink> = self.counts.clone();
        for (method, params) in events {
            handle_notification(method, params, &sink, &mut self.state);
        }
        self.state.input_quiescence()
    }
    /// Quiescence for the queue, and for the work, after `events`.
    fn feed_work(&mut self, events: &[Event]) -> (InputQuiescence, InputQuiescence) {
        (self.feed(events), self.state.work_quiescence())
    }
    fn read_late_status(&mut self, status: Result<Option<&str>, &str>) -> InputQuiescence {
        let sink: Arc<dyn SessionSink> = self.counts.clone();
        reconcile("late", 1, status, &sink, &mut self.state);
        self.state.input_quiescence()
    }
    fn wakes(&self) -> usize {
        self.counts.wakes.load(Ordering::SeqCst)
    }
}

fn started(thread: &str, turn: &str) -> Event {
    (
        "turn/started",
        json!({"threadId": thread, "turn": {"id": turn}}),
    )
}
fn completed(thread: &str, turn: &str) -> Event {
    (
        "turn/completed",
        json!({"threadId": thread, "turn": {"id": turn, "status": "completed", "items": []}}),
    )
}
fn status(thread: &str, kind: &str) -> Event {
    (
        "thread/status/changed",
        json!({"threadId": thread, "status": {"type": kind, "activeFlags": []}}),
    )
}
fn card_opened(child: &str) -> Event {
    (
        "item/completed",
        json!({"threadId": "parent", "item": {
            "type": "subAgentActivity", "id": "call", "kind": "started", "agentThreadId": child,
        }}),
    )
}

#[test]
fn the_parents_end_waits_for_a_child_that_started_before_or_after_its_card() {
    for child in [
        [card_opened("child"), started("child", "c1")],
        [started("child", "c1"), card_opened("child")],
    ] {
        let mut parent = Parent::new();
        assert_eq!(parent.feed(&[started("parent", "p1")]), Busy);
        parent.feed(&child);
        // The parent's result goes out, but the child still runs.
        assert_eq!(parent.feed(&[completed("parent", "p1")]), Busy, "{child:?}");
        assert_eq!(parent.counts.results.load(Ordering::SeqCst), 1);
        assert_eq!(parent.wakes(), 0, "{child:?}");
        assert_eq!(parent.feed(&[completed("child", "c1")]), Quiet, "{child:?}");
        assert_eq!(parent.wakes(), 1, "{child:?}");
        assert_eq!(parent.feed(&[started("parent", "p2")]), Busy);
        assert_eq!(parent.feed(&[completed("parent", "p2")]), Quiet);
    }
}

#[test]
fn a_childs_status_holds_the_queue_until_it_settles_or_the_process_exits() {
    let closed = ("thread/closed", json!({"threadId": "child"}));
    let active = || vec![card_opened("child"), status("child", "active")];
    let then = |event: Event| [active(), vec![event]].concat();
    for (name, events, expected, wakes) in [
        ("active", active(), Busy, 0),
        ("unknown status", then(status("child", "paused")), Busy, 0),
        ("idle", then(status("child", "idle")), Quiet, 1),
        ("closed", then(closed), Quiet, 1),
        ("stranger", vec![status("stranger", "active")], Quiet, 0),
        ("card without work", vec![card_opened("child")], Quiet, 0),
        (
            "settled before its card",
            vec![
                started("child", "c1"),
                status("child", "idle"),
                card_opened("child"),
            ],
            Quiet,
            0,
        ),
    ] {
        let mut parent = Parent::new();
        assert_eq!(parent.feed(&events), expected, "{name}");
        assert_eq!(parent.wakes(), wakes, "{name}");
        assert!(parent.state.children_to_reconcile.is_empty(), "{name}");
        parent.state.clear_transient();
        assert_eq!(parent.state.input_quiescence(), Quiet, "{name}");
    }
}

/// A child adopted after the record of unknown threads filled up, busy until
/// its status read (generation 1) answers.
fn overflowed_child() -> Parent {
    let mut parent = Parent::new();
    let strangers: Vec<_> = (0..64).map(|n| started(&format!("t{n}"), "x")).collect();
    parent.feed(&strangers);
    let late = [started("late", "c1"), card_opened("late")];
    assert_eq!(parent.feed(&late), Busy);
    parent
}

#[test]
fn the_65th_unknown_thread_is_busy_once_adopted_until_a_settled_status_is_read() {
    let timeout = "Request thread/read (id=7) timed out after 30000ms";
    for status in [
        Ok(Some("active")),
        Ok(Some("paused")),
        Ok(None),
        Err(timeout),
    ] {
        let read = overflowed_child().read_late_status(status);
        assert_eq!(read, Busy, "{status:?}");
    }
    let mut parent = overflowed_child();
    assert_eq!(parent.state.children_to_reconcile, [("late".to_owned(), 1)]);
    assert_eq!(parent.read_late_status(Ok(Some("idle"))), Quiet);
    assert_eq!(parent.wakes(), 1);
}

#[test]
fn a_status_read_superseded_by_a_newer_lifecycle_event_is_discarded() {
    let mut parent = overflowed_child();
    // The child settles and starts again while the read is in flight; the
    // read's idle answer predates the new turn.
    parent.feed(&[completed("late", "c1"), started("late", "c2")]);
    assert_eq!(parent.read_late_status(Ok(Some("idle"))), Busy);
    assert_eq!(parent.feed(&[completed("late", "c2")]), Quiet);
}

#[test]
fn child_work_does_not_hold_turn_only_input() {
    let mut state = overflowed_child().state;
    assert_eq!(state.turn_quiescence(), Quiet);
    state.turn_start_pending = true;
    assert_eq!(state.turn_quiescence(), Busy);
    state.turn_start_pending = false;
    state.current_turn_id = Some("follow-up".into());
    assert_eq!(state.turn_quiescence(), Busy);
}

/// A `commandExecution` with a PTY `processId` completes only when its process
/// exits (`unified_exec::async_watcher`), which can be after its turn.
fn exec(method: &'static str, turn: &str, process: Option<&str>) -> Event {
    let done = method == "item/completed";
    (
        method,
        json!({"threadId": "parent", "turnId": turn, "item": {
            "type": "commandExecution", "id": format!("call-{process:?}"), "command": "cargo test",
            "commandActions": [], "cwd": "/repo", "processId": process,
            "status": if done { "completed" } else { "inProgress" },
        }}),
    )
}

#[test]
fn a_terminal_outliving_its_turn_keeps_the_work_busy_but_not_the_queue() {
    let mut parent = Parent::new();
    // Neither a command without a terminal nor one that exits in its turn
    // stays live; the third's process is still running when the turn ends.
    let after_turn = parent.feed_work(&[
        started("parent", "t1"),
        exec("item/started", "t1", None),
        exec("item/started", "t1", Some("7")),
        exec("item/completed", "t1", Some("7")),
        exec("item/started", "t1", Some("42")),
        completed("parent", "t1"),
    ]);
    assert_eq!(after_turn, (Quiet, Busy));
    let wakes = parent.wakes();
    let exited = parent.feed_work(&[exec("item/completed", "t1", Some("42"))]);
    assert_eq!(exited, (Quiet, Quiet));
    assert_eq!(parent.wakes(), wakes + 1, "the last work wakes the queue");

    parent.feed(&[
        started("parent", "t2"),
        exec("item/started", "t2", Some("43")),
        completed("parent", "t2"),
        started("parent", "t3"),
    ]);
    let wakes = parent.wakes();
    let exited = parent.feed_work(&[exec("item/completed", "t2", Some("43"))]);
    assert_eq!(exited, (Busy, Busy));
    assert_eq!(parent.wakes(), wakes, "the follow-up turn still runs");
    assert_eq!(
        parent.feed_work(&[completed("parent", "t3")]),
        (Quiet, Quiet)
    );
}
