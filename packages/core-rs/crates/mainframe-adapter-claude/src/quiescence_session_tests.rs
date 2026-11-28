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

#[test]
fn writer_check_sees_the_quiescence_at_write_time() {
    let guards = crate::session::QueuedWriteGuards::default();
    let tracker = std::sync::Mutex::new(Quiescence::default());
    let seen = std::sync::Arc::new(std::sync::Mutex::new(None));
    let record = seen.clone();
    guards.lock_recover().insert(
        "q1".into(),
        Box::new(move |status| {
            *record.lock_recover() = Some(status);
            status == InputQuiescence::Quiet
        }),
    );
    // An autonomous turn started after the queue released the prompt.
    tracker
        .lock_recover()
        .observe(&state("running"), Instant::now());
    let line = json!({"type": "user", "uuid": "q1"}).to_string();
    assert!(!admit_line(&guards, &tracker, line.as_bytes()));
    assert_eq!(*seen.lock_recover(), Some(InputQuiescence::Busy));
    let other = json!({"type": "control_request"}).to_string();
    assert!(admit_line(&guards, &tracker, other.as_bytes()));
}
