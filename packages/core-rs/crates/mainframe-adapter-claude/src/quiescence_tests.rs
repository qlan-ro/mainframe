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
/// A background agent's task event; ids keep the CLI's type prefix.
fn task(subtype: &str, id: &str) -> Value {
    typed_task(subtype, id, "local_agent")
}
/// A `run_in_background` bash task's event.
fn shell(subtype: &str, id: &str) -> Value {
    typed_task(subtype, id, "local_bash")
}
fn typed_task(subtype: &str, id: &str, task_type: &str) -> Value {
    json!({"type": "system", "subtype": subtype, "task_id": id, "task_type": task_type, "status": "completed"})
}
fn tasks(ids: &[&str]) -> Value {
    let list: Vec<Value> = ids
        .iter()
        .map(|id| {
            let task_type = if id.starts_with('b') {
                "local_bash"
            } else {
                "local_agent"
            };
            json!({"task_id": id, "task_type": task_type})
        })
        .collect();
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
fn background_agent_holds_through_the_follow_up_turn_it_triggers() {
    let mut cli = Clock::new();
    cli.feed(&[state("running"), system("init")]);
    cli.feed(&[tasks(&["a1"]), task("task_started", "a1")]);
    // The CLI reports idle while the background agent still runs.
    assert_eq!(cli.feed(&[result(), state("idle")]), InputQuiescence::Busy);
    let wakes = cli.wakes;

    // Completion: the follow-up turn's `running` lands ~80 ms later. Until a
    // fresh `idle`, the prompt waits.
    let status = cli.feed(&[
        task("task_updated", "a1"),
        task("task_notification", "a1"),
        tasks(&[]),
    ]);
    assert_eq!(status, InputQuiescence::Busy);
    assert_eq!(cli.wakes, wakes, "no wake before the follow-up turn ends");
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
    cli.feed(&[state("running"), system("init"), task("task_started", "a1")]);
    cli.feed(&[result(), state("idle")]);
    // A new turn runs; the task finishes inside it.
    cli.feed(&[state("running"), system("init")]);
    cli.feed(&[task("task_notification", "a1"), tasks(&[])]);
    // No idle after this result: the CLI runs the follow-up turn next.
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Busy);
    cli.feed(&[system("init")]);
    assert_eq!(cli.feed(&[result(), state("idle")]), InputQuiescence::Quiet);
}

#[test]
fn agent_notification_waits_for_a_fresh_idle_not_a_timer() {
    let mut cli = Clock::new();
    cli.feed(&[state("running"), system("init"), result(), state("idle")]);
    assert_eq!(
        cli.feed(&[task("task_notification", "a1")]),
        InputQuiescence::Busy
    );
    // However late the follow-up turn starts, no timer releases the prompt.
    cli.now += Duration::from_secs(120);
    assert_eq!(cli.status(), InputQuiescence::Busy);
    assert_eq!(
        cli.feed(&[state("running"), system("init"), result()]),
        InputQuiescence::Busy
    );
    assert_eq!(cli.feed(&[state("idle")]), InputQuiescence::Quiet);
}

#[test]
fn background_shell_tasks_do_not_hold_the_queue() {
    let mut cli = Clock::new();
    cli.feed(&[state("running"), system("init")]);
    // A dev server started with `run_in_background` outlives the turn.
    cli.feed(&[shell("task_started", "b1"), tasks(&["b1"])]);
    assert_eq!(cli.feed(&[result(), state("idle")]), InputQuiescence::Quiet);
    assert!(cli.wakes >= 1);
    // Its notification starts no settle window either.
    assert_eq!(
        cli.feed(&[shell("task_notification", "b1"), tasks(&[])]),
        InputQuiescence::Quiet
    );
}

/// The installed CLI's `task_notification` carries no `task_type`.
fn untyped_notification(id: &str) -> Value {
    json!({"type": "system", "subtype": "task_notification", "task_id": id, "status": "completed"})
}

#[test]
fn an_untyped_notification_for_a_typed_shell_start_does_not_hold() {
    let mut cli = Clock::new();
    cli.feed(&[
        state("running"),
        system("init"),
        shell("task_started", "x1"),
    ]);
    assert_eq!(cli.feed(&[result(), state("idle")]), InputQuiescence::Quiet);
    assert_eq!(
        cli.feed(&[untyped_notification("x1")]),
        InputQuiescence::Quiet,
        "the shell's end is not an agent's"
    );
    // A task the tracker never saw typed still holds, the safe side.
    assert_eq!(
        cli.feed(&[untyped_notification("x2")]),
        InputQuiescence::Busy
    );
}

#[test]
fn a_shell_known_from_a_task_list_stays_a_shell_after_the_list_drops_it() {
    let mut cli = Clock::new();
    cli.feed(&[state("running"), system("init"), tasks(&["b1"])]);
    cli.feed(&[result(), state("idle"), tasks(&[])]);
    assert_eq!(
        cli.feed(&[untyped_notification("b1")]),
        InputQuiescence::Quiet
    );
}

#[test]
fn a_background_agent_holds_beside_a_running_shell_task() {
    let mut cli = Clock::new();
    cli.feed(&[state("running"), system("init"), tasks(&["b1", "a1"])]);
    assert_eq!(cli.feed(&[result(), state("idle")]), InputQuiescence::Busy);
    // The agent's bash task ends; the agent still holds.
    assert_eq!(
        cli.feed(&[shell("task_notification", "b2"), tasks(&["b1", "a1"])]),
        InputQuiescence::Busy
    );
    cli.feed(&[task("task_notification", "a1"), tasks(&["b1"])]);
    assert_eq!(
        cli.feed(&[state("running"), system("init"), result(), state("idle")]),
        InputQuiescence::Quiet
    );
}

#[test]
fn without_session_states_result_ends_the_turn_and_init_ends_the_window() {
    let mut cli = Clock::new();
    cli.feed(&[system("init")]);
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Quiet);

    cli.feed(&[system("init"), task("task_started", "a1")]);
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Busy);
    assert!(settling(cli.feed(&[task("task_notification", "a1")])));
    assert_eq!(cli.feed(&[system("init")]), InputQuiescence::Busy);
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Quiet);
}

/// Legacy CLIs only: the follow-up turn is assumed to start within
/// `FALLBACK_SETTLE` (observed 10-80 ms). A later start is not covered; the
/// chat's writer recheck still stops a prompt not yet written when it starts.
#[test]
fn without_session_states_a_late_follow_up_is_outside_the_window() {
    let mut cli = Clock::new();
    cli.feed(&[system("init"), task("task_started", "a1"), result()]);
    assert!(settling(cli.feed(&[task("task_notification", "a1")])));
    // Inside the window a follow-up start holds the prompt.
    cli.now += FALLBACK_SETTLE / 2;
    assert!(settling(cli.status()));
    // Past the window the CLI counts as quiet ...
    cli.now += FALLBACK_SETTLE;
    assert_eq!(cli.status(), InputQuiescence::Quiet);
    // ... until the late follow-up turn's `init` makes it busy again.
    assert_eq!(cli.feed(&[system("init")]), InputQuiescence::Busy);
    assert_eq!(cli.feed(&[result()]), InputQuiescence::Quiet);
}

#[test]
fn without_session_states_the_window_runs_from_the_turn_end() {
    let mut cli = Clock::new();
    cli.feed(&[system("init"), task("task_notification", "a1")]);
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

#[path = "quiescence_session_tests.rs"]
mod session;

#[test]
fn result_releases_turn_only_input_while_an_agent_is_active() {
    let mut clock = Clock::new();
    clock.feed(&[state("running"), task("task_started", "agent")]);
    assert_eq!(clock.tracker.turn_quiescence(), InputQuiescence::Busy);
    assert_eq!(clock.feed(&[result()]), InputQuiescence::Busy);
    assert_eq!(clock.tracker.turn_quiescence(), InputQuiescence::Quiet);
    clock.feed(&[state("running")]);
    assert_eq!(clock.tracker.turn_quiescence(), InputQuiescence::Busy);
}

#[test]
fn without_session_states_a_shell_end_settles_the_work_after_its_follow_up_turn() {
    let mut cli = Clock::new();
    let work = |cli: &Clock| cli.tracker.work_status(cli.now);
    cli.feed(&[system("init"), shell("task_started", "b1"), result()]);
    assert_eq!(cli.status(), InputQuiescence::Quiet);
    assert_eq!(work(&cli), InputQuiescence::Busy);
    cli.feed(&[shell("task_notification", "b1")]);
    // The follow-up turn may still start.
    assert!(settling(work(&cli)));
    cli.feed(&[system("init")]);
    assert_eq!(work(&cli), InputQuiescence::Busy);
    cli.feed(&[result()]);
    assert_eq!(work(&cli), InputQuiescence::Quiet);
}
