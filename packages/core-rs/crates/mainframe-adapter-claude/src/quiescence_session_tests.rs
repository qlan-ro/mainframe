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

/// A queued prompt's guard that records what its final check was given.
#[derive(Clone)]
struct Recorder {
    tracker: std::sync::Arc<std::sync::Mutex<Quiescence>>,
    /// An autonomous turn starts while the chat does its bookkeeping.
    turn_during_prepare: bool,
    seen: std::sync::Arc<std::sync::Mutex<Vec<InputQuiescence>>>,
    commits: std::sync::Arc<AtomicUsize>,
}

impl mainframe_adapter_api::adapter::QueuedWriteGuard for Recorder {
    fn prepare(&mut self) -> bool {
        if self.turn_during_prepare {
            running(&self.tracker);
        }
        true
    }
    fn admit(&mut self, quiescence: InputQuiescence) -> bool {
        self.seen.lock_recover().push(quiescence);
        quiescence == InputQuiescence::Quiet
    }
    fn committed(&mut self) {
        self.commits.fetch_add(1, Ordering::SeqCst);
    }
}

fn running(tracker: &std::sync::Mutex<Quiescence>) {
    tracker
        .lock_recover()
        .observe(&state("running"), Instant::now());
}

const PIPE: usize = 32;

/// The session's stdin writer over a small in-memory pipe, with one queued
/// prompt `q1` guarded.
fn guarded_writer(
    turn_during_prepare: bool,
) -> (
    mainframe_runtime::process::StdinWriter,
    tokio::io::DuplexStream,
    Recorder,
) {
    let guards = crate::session::QueuedWriteGuards::default();
    let tracker = std::sync::Arc::new(std::sync::Mutex::new(Quiescence::default()));
    let recorder = Recorder {
        tracker: tracker.clone(),
        turn_during_prepare,
        seen: Default::default(),
        commits: Default::default(),
    };
    guards
        .lock_recover()
        .insert("q1".into(), Box::new(recorder.clone()));
    let (ours, theirs) = tokio::io::duplex(PIPE);
    let writer = mainframe_runtime::process::spawn_gated_writer(Some(ours), move |line| {
        admit_line(&guards, &tracker, line)
    });
    (writer, theirs, recorder)
}

fn queued_line() -> Vec<u8> {
    format!("{}\n", json!({"type": "user", "uuid": "q1"})).into_bytes()
}

async fn read_exact(pipe: &mut tokio::io::DuplexStream, count: usize) -> Vec<u8> {
    use tokio::io::AsyncReadExt as _;
    let mut bytes = vec![0; count];
    tokio::time::timeout(
        std::time::Duration::from_secs(2),
        pipe.read_exact(&mut bytes),
    )
    .await
    .expect("bytes never arrived")
    .unwrap();
    bytes
}

/// What reaches the pipe after `marker`, a plain line sent last.
async fn assert_only(pipe: &mut tokio::io::DuplexStream, marker: &[u8]) {
    assert_eq!(read_exact(pipe, marker.len()).await, marker);
}

#[tokio::test]
async fn a_turn_that_starts_during_the_bookkeeping_stops_the_write() {
    let (writer, mut pipe, recorder) = guarded_writer(true);
    writer.write(queued_line()).await.unwrap();
    writer.write(b"marker\n".to_vec()).await.unwrap();
    assert_only(&mut pipe, b"marker\n").await;
    assert_eq!(*recorder.seen.lock_recover(), [InputQuiescence::Busy]);
    assert_eq!(recorder.commits.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_turn_that_starts_while_the_pipe_is_full_stops_the_write() {
    let (writer, mut pipe, recorder) = guarded_writer(false);
    let filler = vec![b'f'; PIPE];
    writer.write(filler.clone()).await.unwrap();
    writer.write(queued_line()).await.unwrap();
    // The guard passed its check, and the line waits for room.
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        while recorder.seen.lock_recover().is_empty() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    running(&recorder.tracker);
    assert_eq!(read_exact(&mut pipe, PIPE).await, filler);
    writer.write(b"marker\n".to_vec()).await.unwrap();
    assert_only(&mut pipe, b"marker\n").await;
    assert_eq!(
        recorder.seen.lock_recover().last(),
        Some(&InputQuiescence::Busy)
    );
    assert_eq!(recorder.commits.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_quiet_session_writes_the_queued_line_and_commits() {
    let (writer, mut pipe, recorder) = guarded_writer(false);
    let line = queued_line();
    writer.write(line.clone()).await.unwrap();
    assert_eq!(read_exact(&mut pipe, line.len()).await, line);
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        while recorder.commits.load(Ordering::SeqCst) == 0 {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
}
