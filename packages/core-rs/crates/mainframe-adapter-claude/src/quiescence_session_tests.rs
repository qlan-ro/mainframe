//! The tracker wired into a live `ClaudeSession`: stdout events and the
//! stdin writer's check.
use super::*;
use mainframe_adapter_api::adapter::FirstWrite;
use mainframe_runtime::process::LineAdmission;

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
            codex_home: None,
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
fn a_background_shell_keeps_the_work_busy_through_its_follow_up_turn() {
    let session = std::sync::Arc::new(ClaudeSession::new(
        mainframe_types::adapter::SessionOptions {
            codex_home: None,
            project_path: "/tmp".into(),
            chat_id: None,
            mainframe_chat_id: "quiescence-shell-chat".into(),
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
        (session.input_quiescence(), session.work_quiescence())
    };
    use InputQuiescence::{Busy, Quiet};
    // The child starts `cargo test` in the background and ends its turn.
    feed(&[
        state("running"),
        system("init"),
        shell("task_started", "b1"),
    ]);
    assert_eq!(feed(&[result(), state("idle")]), (Quiet, Busy));
    // The command ends: its notification starts a follow-up turn.
    assert_eq!(feed(&[shell("task_notification", "b1")]), (Quiet, Busy));
    assert_eq!(feed(&[state("running"), system("init")]), (Busy, Busy));
    assert_eq!(feed(&[result()]), (Busy, Busy));
    assert_eq!(feed(&[state("idle")]), (Quiet, Quiet));
}

/// A queued prompt's guard that records what its final check was given, and
/// whether the tracker was still locked while it ran. It writes only while
/// the CLI is quiet.
#[derive(Clone)]
struct Recorder {
    tracker: std::sync::Arc<std::sync::Mutex<Quiescence>>,
    seen: std::sync::Arc<std::sync::Mutex<Vec<(InputQuiescence, bool)>>>,
    commits: std::sync::Arc<AtomicUsize>,
}

impl mainframe_adapter_api::adapter::QueuedWriteGuard for Recorder {
    fn admit(&mut self, quiescence: InputQuiescence, write: &mut dyn FnMut() -> FirstWrite) {
        let locked = self.tracker.try_lock().is_err();
        self.seen.lock_recover().push((quiescence, locked));
        if quiescence == InputQuiescence::Quiet {
            write();
        }
    }
    fn committed(&mut self) {
        self.commits.fetch_add(1, Ordering::SeqCst);
    }
}

/// The session's write admission with one queued prompt `q1` guarded.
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

/// A stdin pipe that reports a provider turn the moment the writer offers it
/// bytes, if the tracker is free to take the event. The event lands between
/// the final check and the first byte unless the check still holds the lock.
struct RacingPipe {
    tracker: std::sync::Arc<std::sync::Mutex<Quiescence>>,
    raced: std::sync::Arc<std::sync::atomic::AtomicBool>,
    bytes: std::sync::Arc<std::sync::Mutex<Vec<u8>>>,
}

impl tokio::io::AsyncWrite for RacingPipe {
    fn poll_write(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
        buf: &[u8],
    ) -> std::task::Poll<std::io::Result<usize>> {
        if let Ok(mut tracker) = self.tracker.try_lock() {
            tracker.observe(&state("running"), Instant::now());
            self.raced.store(true, Ordering::SeqCst);
        }
        self.bytes.lock_recover().extend_from_slice(buf);
        std::task::Poll::Ready(Ok(buf.len()))
    }
    fn poll_flush(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::task::Poll::Ready(Ok(()))
    }
    fn poll_shutdown(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::task::Poll::Ready(Ok(()))
    }
}

#[tokio::test]
async fn no_provider_event_lands_between_the_final_check_and_the_first_byte() {
    let (guards, recorder) = guarded();
    let pipe = RacingPipe {
        tracker: recorder.tracker.clone(),
        raced: Default::default(),
        bytes: Default::default(),
    };
    let (raced, bytes) = (pipe.raced.clone(), pipe.bytes.clone());
    let tracker = recorder.tracker.clone();
    let writer = mainframe_runtime::process::spawn_gated_writer(Some(pipe), move |line| {
        admit_line(&guards, &tracker, line)
    });
    writer.write(queued_line()).await.unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        while recorder.commits.load(Ordering::SeqCst) == 0 {
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("the queued line was never written");
    assert_eq!(*bytes.lock_recover(), queued_line());
    assert_eq!(
        *recorder.seen.lock_recover(),
        [(InputQuiescence::Quiet, true)]
    );
    assert!(
        !raced.load(Ordering::SeqCst),
        "a provider turn was reported after the check passed and before the first byte"
    );
}

/// Runs `line` through the session's admission the way the writer does, with
/// a pipe that always has room; whether the line went out.
fn write_line(guards: &crate::session::QueuedWriteGuards, recorder: &Recorder) -> bool {
    match admit_line(guards, &recorder.tracker, &queued_line()) {
        LineAdmission::Write => true,
        LineAdmission::Skip => false,
        LineAdmission::Gated(mut gate) => {
            let mut wrote = false;
            gate.admit(&mut || {
                wrote = true;
                FirstWrite::Accepted
            });
            if wrote {
                gate.committed();
            }
            wrote
        }
    }
}

#[test]
fn a_reported_turn_keeps_the_queued_line_unwritten() {
    let (guards, recorder) = guarded();
    recorder
        .tracker
        .lock_recover()
        .observe(&state("running"), Instant::now());
    assert!(!write_line(&guards, &recorder));
    assert_eq!(
        *recorder.seen.lock_recover(),
        [(InputQuiescence::Busy, true)]
    );
    assert_eq!(recorder.commits.load(Ordering::SeqCst), 0);
    // Lines without a guard pass.
    assert!(write_line(&guards, &recorder));
}

#[test]
fn only_a_queued_line_that_went_out_awaits_a_turn_for_interrupts() {
    let (guards, recorder) = guarded();
    let tracker = &recorder.tracker;
    tracker
        .lock_recover()
        .observe(&state("running"), Instant::now());
    assert!(!write_line(&guards, &recorder));
    tracker
        .lock_recover()
        .observe(&state("idle"), Instant::now());
    assert_eq!(tracker.lock_recover().interrupt_target(), None);

    let (guards, recorder) = guarded();
    assert!(write_line(&guards, &recorder));
    assert_eq!(recorder.tracker.lock_recover().interrupt_target(), Some(1));
}
