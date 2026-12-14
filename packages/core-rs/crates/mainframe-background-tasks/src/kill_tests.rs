use super::chat::{KillTasksForChatResult, kill_tasks_for_chat_under};
use super::*;
use crate::process::fake::{EVERY_FILE, FakeProcess, FakeProcesses, OnTerm};
use crate::tracker::TaskSeed;
use mainframe_types::background_task::{
    BackgroundTaskStatus, BackgroundTaskToolName, BackgroundWorkKind,
};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

const SPOOL_FILE: &str = "/tmp/claude-501/-x/sess/tasks/t1.output";
const WRITER: u32 = 42;

/// A session that gives every stop request the same answer and counts them.
struct Session(Result<(), &'static str>, AtomicUsize);

impl Session {
    fn answering(answer: Result<(), &'static str>) -> Self {
        Self(answer, AtomicUsize::new(0))
    }

    fn requests(&self) -> usize {
        self.1.load(Ordering::SeqCst)
    }
}

impl SessionLike for Session {
    fn stop_background_task<'a>(
        &'a self,
        _task_id: &'a str,
    ) -> BoxFuture<'a, Result<(), StopRefused>> {
        self.1.fetch_add(1, Ordering::SeqCst);
        Box::pin(async { self.0.map_err(|reason| StopRefused(reason.to_owned())) })
    }
}

fn seed(tracker: &BackgroundTaskTracker, id: &str, output_path: &str) -> BackgroundTask {
    let seed = TaskSeed {
        id: id.to_string(),
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "u".to_string(),
        command: "x".to_string(),
        description: String::new(),
        workflow_name: None,
    };
    tracker.start("c1", seed, output_path.to_string())
}

/// A tracker over `processes` with one running task `t1` spooling to
/// [`SPOOL_FILE`].
fn tracker_of(processes: &Arc<FakeProcesses>) -> BackgroundTaskTracker {
    let tracker = BackgroundTaskTracker::with_processes(processes.clone());
    seed(&tracker, "t1", SPOOL_FILE);
    tracker
}

fn status(tracker: &BackgroundTaskTracker) -> BackgroundTaskStatus {
    tracker.get("c1", "t1").unwrap().status
}

async fn kill(
    tracker: &BackgroundTaskTracker,
    task_id: &str,
    session: Option<&dyn SessionLike>,
) -> Result<KillOutcome, KillError> {
    let args = KillArgs {
        chat_id: "c1",
        task_id,
        session,
        tracker,
    };
    kill_background_task(args).await
}

async fn kill_chat(
    tracker: &BackgroundTaskTracker,
    session: Option<&dyn SessionLike>,
    worktree_path: Option<&str>,
    spool_root: &Path,
) -> KillTasksForChatResult {
    let args = KillTasksForChatArgs {
        chat_id: "c1",
        worktree_path,
        session,
        tracker,
    };
    kill_tasks_for_chat_under(args, spool_root).await
}

fn outcome(via: Via, warning: Option<&str>) -> KillOutcome {
    KillOutcome {
        via,
        warning: warning.map(str::to_owned),
    }
}

#[tokio::test(start_paused = true)]
async fn a_task_the_session_stops_is_not_signalled_or_marked() {
    let processes = FakeProcesses::new([(WRITER, FakeProcess::new().writes(SPOOL_FILE))]);
    let tracker = tracker_of(&processes);
    let session = Session::answering(Ok(()));
    let killed = kill(&tracker, "t1", Some(&session)).await;
    assert_eq!(killed, Ok(outcome(Via::StopTask, None)));
    assert_eq!(processes.alive(), [WRITER]);
    assert_eq!(status(&tracker), BackgroundTaskStatus::Running);
}

#[tokio::test(start_paused = true)]
async fn a_refused_stop_falls_back_to_the_spool_writers() {
    let processes = FakeProcesses::new([
        (WRITER, FakeProcess::new().writes(SPOOL_FILE)),
        (43, FakeProcess::new().child_of(WRITER).protected()),
        (99, FakeProcess::new().writes("/another/file")),
    ]);
    let tracker = tracker_of(&processes);
    let session = Session::answering(Err("offline"));
    let killed = kill(&tracker, "t1", Some(&session)).await.unwrap();
    assert_eq!(killed.via, Via::Signal);
    assert!(killed.warning.unwrap().contains("pid 43: "));
    assert_eq!(processes.alive(), [43, 99]);
    let task = tracker.get("c1", "t1").unwrap();
    assert_eq!(task.status, BackgroundTaskStatus::Stopped);
    assert_eq!(task.summary.as_deref(), Some("killed via signal"));
    assert_eq!(task.output_path.as_deref(), Some(SPOOL_FILE));
}

#[tokio::test(start_paused = true)]
async fn a_server_outliving_its_shell_does_not_survive_the_kill() {
    let server = FakeProcess::new().writes(SPOOL_FILE);
    let server = server.child_of(WRITER).on_term(OnTerm::Ignore);
    let processes = FakeProcesses::new([
        (WRITER, FakeProcess::new().writes(SPOOL_FILE)),
        (43, server),
    ]);
    let tracker = tracker_of(&processes);
    let killed = kill(&tracker, "t1", None).await;
    assert_eq!(killed, Ok(outcome(Via::Signal, None)));
    assert!(processes.alive().is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_task_with_nothing_to_signal_reports_why_the_session_refused() {
    for (session, expected) in [(Some("timeout"), "timeout"), (None, "no live writer")] {
        let tracker = tracker_of(&FakeProcesses::new([]));
        let session = session.map(|error| Session::answering(Err(error)));
        let session = session.as_ref().map(|session| session as &dyn SessionLike);
        let error = kill(&tracker, "t1", session).await.unwrap_err();
        assert!(matches!(error, KillError::Unreachable { .. }), "{error:?}");
        assert_eq!(error.to_string(), expected);
        assert_eq!(status(&tracker), BackgroundTaskStatus::Running);
    }
}

#[tokio::test(start_paused = true)]
async fn a_task_without_a_spool_file_is_unreachable() {
    let processes = FakeProcesses::new([(WRITER, FakeProcess::new().writes(EVERY_FILE))]);
    let mut task = seed(&tracker_of(&processes), "t2", "");
    task.output_path = None;
    let tracker = BackgroundTaskTracker::with_processes(processes);
    tracker.adopt("c1", task);
    let error = kill(&tracker, "t2", None).await.unwrap_err();
    assert_eq!(error, KillError::Unreachable { stop_error: None });
}

#[tokio::test(start_paused = true)]
async fn a_writer_that_cannot_be_stopped_keeps_the_task_running() {
    let cases = [
        (FakeProcess::new().protected(), "permission denied"),
        (FakeProcess::new().unverifiable(), "could not be verified"),
    ];
    for (writer, reason) in cases {
        let processes = FakeProcesses::new([(WRITER, writer.writes(SPOOL_FILE))]);
        let tracker = tracker_of(&processes);
        let error = kill(&tracker, "t1", None).await.unwrap_err();
        assert!(matches!(error, KillError::SignalFailed(_)), "{error:?}");
        assert!(error.to_string().contains(reason), "{error}");
        assert_eq!(status(&tracker), BackgroundTaskStatus::Running);
    }
}

#[tokio::test(start_paused = true)]
async fn a_writer_that_appears_during_the_kill_is_reported_as_a_survivor() {
    let processes = FakeProcesses::new([(WRITER, FakeProcess::new().writes(SPOOL_FILE))]);
    let tracker = tracker_of(&processes);
    processes.on_probe({
        let mut probes = 0;
        move |table, _| {
            probes += 1;
            if probes == 3 {
                table.insert(77, FakeProcess::new().writes(SPOOL_FILE));
            }
        }
    });
    let error = kill(&tracker, "t1", None).await.unwrap_err();
    assert_eq!(error, KillError::Survivors { pids: vec![77] });
    assert_eq!(error.to_string(), "pids still alive: 77");
    assert_eq!(status(&tracker), BackgroundTaskStatus::Running);
}

#[tokio::test(start_paused = true)]
async fn a_failed_probe_keeps_the_task_running_whenever_it_fails() {
    for failing_probe in 0..3 {
        let processes = FakeProcesses::new([(WRITER, FakeProcess::new().writes(SPOOL_FILE))]);
        processes.fail_probes_from(failing_probe, LsofError::TimedOut);
        let tracker = tracker_of(&processes);
        let error = kill(&tracker, "t1", None).await.unwrap_err();
        assert_eq!(error.to_string(), "writer probe failed: lsof timed out");
        assert_eq!(status(&tracker), BackgroundTaskStatus::Running);
    }
}

#[tokio::test]
async fn an_unknown_task_is_not_found() {
    let tracker = tracker_of(&FakeProcesses::new([]));
    assert_eq!(
        kill(&tracker, "ghost", None).await,
        Err(KillError::NotFound)
    );
}

#[tokio::test(start_paused = true)]
async fn discarding_a_chat_marks_every_task_the_session_stopped() {
    let tracker = tracker_of(&FakeProcesses::new([]));
    seed(&tracker, "t2", "/p/t2.output");
    let session = Session::answering(Ok(()));
    let result = kill_chat(&tracker, Some(&session), None, Path::new("/unused")).await;
    let mut killed: Vec<_> = result.killed.iter().map(|(id, _)| id.as_str()).collect();
    killed.sort_unstable();
    assert_eq!(killed, ["t1", "t2"]);
    assert!(tracker.list_live("c1").is_empty());
}

#[tokio::test(start_paused = true)]
async fn discarding_a_chat_reports_the_tasks_it_could_not_stop() {
    let tracker = tracker_of(&FakeProcesses::new([]));
    let result = kill_chat(&tracker, None, None, Path::new("/unused")).await;
    let unreachable = KillError::Unreachable { stop_error: None };
    assert_eq!(result.failed, [("t1".to_string(), unreachable)]);
    assert_eq!(status(&tracker), BackgroundTaskStatus::Running);
}

#[tokio::test]
async fn a_recovered_task_is_never_stopped() {
    let mut task = seed(&tracker_of(&FakeProcesses::new([])), "old", SPOOL_FILE);
    task.recovered = Some(true);
    let tracker = BackgroundTaskTracker::with_processes(FakeProcesses::new([]));
    tracker.adopt("c1", task);
    let session = Session::answering(Ok(()));
    let result = kill_chat(&tracker, Some(&session), None, Path::new("/unused")).await;
    assert_eq!(result, KillTasksForChatResult::default());
    let killed = kill(&tracker, "old", Some(&session)).await;
    assert_eq!(killed, Err(KillError::Recovered));
    assert_eq!(session.requests(), 0);
}
