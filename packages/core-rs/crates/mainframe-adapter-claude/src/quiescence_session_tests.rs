//! The tracker wired into a live `ClaudeSession`: stdout events and the
//! stdin writer's check.
use super::*;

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
    feed(&[state("running"), system("init"), tasks(&["a1"])]);
    assert_eq!(feed(&[result(), state("idle")]), InputQuiescence::Busy);
    assert_eq!(sink.0.load(Ordering::SeqCst), 0);
    assert_eq!(
        feed(&[task("task_notification", "a1"), tasks(&[])]),
        InputQuiescence::Busy
    );
    assert_eq!(sink.0.load(Ordering::SeqCst), 0);
    assert_eq!(
        feed(&[state("running"), system("init"), result()]),
        InputQuiescence::Busy
    );
    let before = sink.0.load(Ordering::SeqCst);
    assert_eq!(feed(&[state("idle")]), InputQuiescence::Quiet);
    assert_eq!(sink.0.load(Ordering::SeqCst), before + 1);
}

/// A queued prompt's guard that records what its final check was given, and
/// whether the tracker was still locked while it ran.
#[derive(Clone)]
struct Recorder {
    tracker: std::sync::Arc<std::sync::Mutex<Quiescence>>,
    seen: std::sync::Arc<std::sync::Mutex<Vec<(InputQuiescence, bool)>>>,
    commits: std::sync::Arc<AtomicUsize>,
}

impl mainframe_adapter_api::adapter::QueuedWriteGuard for Recorder {
    fn admit(&mut self, quiescence: InputQuiescence) -> bool {
        let locked = self.tracker.try_lock().is_err();
        self.seen.lock_recover().push((quiescence, locked));
        quiescence == InputQuiescence::Quiet
    }
    fn committed(&mut self) {
        self.commits.fetch_add(1, Ordering::SeqCst);
    }
}

/// The session's write filter with one queued prompt `q1` guarded.
fn guarded() -> (crate::session::QueuedWriteGuards, Recorder) {
    let guards = crate::session::QueuedWriteGuards::default();
    let recorder = Recorder {
        tracker: Default::default(),
        seen: Default::default(),
        commits: Default::default(),
    };
    guards
        .lock_recover()
        .insert("q1".into(), Box::new(recorder.clone()));
    (guards, recorder)
}

fn queued_line() -> Vec<u8> {
    format!("{}\n", json!({"type": "user", "uuid": "q1"})).into_bytes()
}

#[test]
fn the_final_check_runs_with_the_tracker_locked() {
    let (guards, recorder) = guarded();
    assert!(admit_line(&guards, &recorder.tracker, &queued_line()));
    // No stdout event could land between the check and the write.
    assert_eq!(
        *recorder.seen.lock_recover(),
        [(InputQuiescence::Quiet, true)]
    );
    assert_eq!(recorder.commits.load(Ordering::SeqCst), 1);
    assert!(guards.lock_recover().is_empty());
}

#[test]
fn a_reported_turn_keeps_the_queued_line_unwritten() {
    let (guards, recorder) = guarded();
    recorder
        .tracker
        .lock_recover()
        .observe(&state("running"), Instant::now());
    assert!(!admit_line(&guards, &recorder.tracker, &queued_line()));
    assert_eq!(
        *recorder.seen.lock_recover(),
        [(InputQuiescence::Busy, true)]
    );
    assert_eq!(recorder.commits.load(Ordering::SeqCst), 0);
    // Lines without a guard pass.
    assert!(admit_line(&guards, &recorder.tracker, &queued_line()));
}
