//! Event orders below mirror metadata-only traces of CLI 2.1.318 (types,
//! subtypes and task ids only; no content).
use super::*;
use mainframe_adapter_api::AdapterSession as _;
use serde_json::json;
use std::sync::atomic::{AtomicUsize, Ordering};

fn system(subtype: &str) -> Value {
    json!({"type": "system", "subtype": subtype})
}
fn state(state: &str) -> Value {
    json!({"type": "system", "subtype": "session_state_changed", "state": state})
}
fn task(subtype: &str, id: &str) -> Value {
    json!({"type": "system", "subtype": subtype, "task_id": id, "task_type": "local_bash", "status": "completed"})
}
fn tasks(ids: &[&str]) -> Value {
    let list: Vec<Value> = ids.iter().map(|id| json!({"task_id": id})).collect();
    json!({"type": "system", "subtype": "background_tasks_changed", "tasks": list})
}
fn result() -> Value {
    json!({"type": "result", "subtype": "success"})
}

struct Clock {
    tracker: Quiescence,
    now: Instant,
    wakes: usize,
}
impl Clock {
    fn new() -> Self {
        Self {
            tracker: Quiescence::default(),
            now: Instant::now(),
            wakes: 0,
        }
    }
    fn feed(&mut self, events: &[Value]) -> InputQuiescence {
        for event in events {
            self.now += Duration::from_millis(5);
            if self.tracker.observe(event, self.now)
                && self.tracker.status(self.now) != InputQuiescence::Busy
            {
                self.wakes += 1;
            }
        }
        self.status()
    }
    fn status(&self) -> InputQuiescence {
        self.tracker.status(self.now)
    }
}

fn settling(status: InputQuiescence) -> bool {
    matches!(status, InputQuiescence::Settling(_))
}

#[test]
fn plain_turn_end_is_quiet_and_wakes_the_queue() {
    let mut cli = Clock::new();
    assert_eq!(
        cli.feed(&[state("running"), system("init")]),
        InputQuiescence::Busy
    );
    assert_eq!(cli.feed(&[result(), state("idle")]), InputQuiescence::Quiet);
    assert!(cli.wakes >= 1);
}

#[test]
fn background_task_holds_through_the_follow_up_turn_it_triggers() {
    let mut cli = Clock::new();
    cli.feed(&[state("running"), system("init")]);
    cli.feed(&[tasks(&["b1"]), task("task_started", "b1")]);
    // The CLI reports idle while the background bash task still runs.
    assert_eq!(cli.feed(&[result(), state("idle")]), InputQuiescence::Busy);
    let wakes = cli.wakes;

    // Completion: the follow-up turn's `running` lands ~80 ms later.
    let status = cli.feed(&[
        task("task_updated", "b1"),
        task("task_notification", "b1"),
        tasks(&[]),
    ]);
    assert!(
        settling(status),
        "a follow-up turn may still start: {status:?}"
    );
    assert_eq!(
        cli.feed(&[state("running"), system("init")]),
        InputQuiescence::Busy
    );
    // The follow-up turn's result alone is not the turn-over signal.
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Busy);
    assert_eq!(cli.feed(&[state("idle")]), InputQuiescence::Quiet);
    assert!(cli.wakes > wakes);
}

#[test]
fn notification_during_a_turn_waits_for_the_follow_up_after_its_result() {
    let mut cli = Clock::new();
    cli.feed(&[state("running"), system("init"), task("task_started", "b1")]);
    cli.feed(&[result(), state("idle")]);
    // A new turn runs; the task finishes inside it.
    cli.feed(&[state("running"), system("init")]);
    cli.feed(&[task("task_notification", "b1"), tasks(&[])]);
    // No idle after this result: the CLI runs the follow-up turn next.
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Busy);
    cli.feed(&[system("init")]);
    assert_eq!(cli.feed(&[result(), state("idle")]), InputQuiescence::Quiet);
}

#[test]
fn notification_that_starts_nothing_settles_after_the_window() {
    let mut cli = Clock::new();
    cli.feed(&[state("running"), system("init"), result(), state("idle")]);
    assert!(settling(cli.feed(&[task("task_notification", "b1")])));
    cli.now += STATE_SETTLE;
    assert_eq!(cli.status(), InputQuiescence::Quiet);
}

#[test]
fn without_session_states_result_ends_the_turn_and_init_ends_the_window() {
    let mut cli = Clock::new();
    cli.feed(&[system("init")]);
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Quiet);

    cli.feed(&[system("init"), task("task_started", "b1")]);
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Busy);
    assert!(settling(cli.feed(&[task("task_notification", "b1")])));
    assert_eq!(cli.feed(&[system("init")]), InputQuiescence::Busy);
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Quiet);
}

#[test]
fn without_session_states_the_window_runs_from_the_turn_end() {
    let mut cli = Clock::new();
    cli.feed(&[system("init"), task("task_notification", "b1")]);
    cli.now += FALLBACK_SETTLE;
    // Absorbed mid-turn or not, the follow-up could only start after the result.
    assert!(settling(cli.feed(&[result()])));
    cli.now += FALLBACK_SETTLE;
    assert_eq!(cli.status(), InputQuiescence::Quiet);
}

#[test]
fn subagent_results_do_not_end_the_parent_turn() {
    let mut cli = Clock::new();
    cli.feed(&[system("init")]);
    let child = json!({"type": "result", "subtype": "success", "parent_tool_use_id": "toolu_1"});
    assert_eq!(cli.feed(&[child]), InputQuiescence::Busy);
}

#[derive(Default)]
struct WakeSink(AtomicUsize);
impl SessionSink for WakeSink {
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

#[test]
fn stdout_events_drive_the_session_quiescence_and_wake() {
    let session = std::sync::Arc::new(ClaudeSession::new(
        mainframe_types::adapter::SessionOptions {
            project_path: "/tmp".into(),
            chat_id: None,
            mainframe_chat_id: "quiescence-chat".into(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        std::sync::Arc::new(mainframe_background_tasks::tracker::BackgroundTaskTracker::new()),
        std::sync::Arc::new(mainframe_claude_workflows::store::ClaudeWorkflowStore::new()),
        mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"),
    ));
    session.init_weak();
    let sink = WakeSink::default();
    let feed = |events: &[Value]| {
        for event in events {
            let line = format!("{event}\n");
            crate::events::handle_stdout(&session, line.as_bytes(), &sink);
        }
        session.input_quiescence()
    };
    feed(&[state("running"), system("init"), tasks(&["b1"])]);
    assert_eq!(feed(&[result(), state("idle")]), InputQuiescence::Busy);
    assert_eq!(sink.0.load(Ordering::SeqCst), 0);
    assert!(settling(feed(&[
        task("task_notification", "b1"),
        tasks(&[])
    ])));
    assert_eq!(
        feed(&[state("running"), system("init"), result()]),
        InputQuiescence::Busy
    );
    let before = sink.0.load(Ordering::SeqCst);
    assert_eq!(feed(&[state("idle")]), InputQuiescence::Quiet);
    assert_eq!(sink.0.load(Ordering::SeqCst), before + 1);
}
