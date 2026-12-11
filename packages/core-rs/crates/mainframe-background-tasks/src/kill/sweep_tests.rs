use super::*;
use crate::process::fake::{EVERY_FILE, FakeProcess, FakeProcesses};
use crate::tracker::TaskSeed;
use mainframe_types::background_task::{
    BackgroundTask, BackgroundTaskToolName, BackgroundWorkKind,
};
use std::fs;
use std::os::unix::fs::symlink;
use std::path::PathBuf;
use std::sync::Arc;
use tempfile::TempDir;

const WRITER: u32 = 999;

/// A worktree whose name the CLI has to escape, and its spool directory
/// holding `sess-a/tasks/leftover.output`.
struct Fixture {
    dir: TempDir,
    output: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let worktree = dir.path().join("my_app v2");
        fs::create_dir(&worktree).unwrap();
        let worktree = fs::canonicalize(worktree).unwrap();
        let segment = worktree
            .to_str()
            .unwrap()
            .replace(['/', '.', '_', ' '], "-");
        let tasks = dir.path().join("spool").join(segment).join("sess-a/tasks");
        fs::create_dir_all(&tasks).unwrap();
        let output = tasks.join("leftover.output");
        fs::write(&output, b"x").unwrap();
        Self { dir, output }
    }

    fn session_dir(&self) -> &Path {
        self.output.ancestors().nth(2).unwrap()
    }

    fn worktree(&self) -> PathBuf {
        fs::canonicalize(self.dir.path().join("my_app v2")).unwrap()
    }

    async fn sweep(&self, tracker: &BackgroundTaskTracker) -> Vec<SweptEntry> {
        sweep_worktree(
            tracker,
            "c1",
            self.worktree().to_str().unwrap(),
            &self.dir.path().join("spool"),
        )
        .await
    }
}

fn start(tracker: &BackgroundTaskTracker, chat_id: &str, fixture: &Fixture) -> BackgroundTask {
    let seed = TaskSeed {
        id: "leftover".to_string(),
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: String::new(),
        command: String::new(),
        description: String::new(),
        workflow_name: None,
    };
    let output = fixture.output.to_str().unwrap().to_string();
    tracker.start(chat_id, seed, output)
}

fn writer_everywhere(writer: FakeProcess) -> Arc<FakeProcesses> {
    FakeProcesses::new([(WRITER, writer.writes(EVERY_FILE))])
}

#[tokio::test(start_paused = true)]
async fn stops_writers_of_every_spool_file_with_one_probe_but_never_the_daemon() {
    let fixture = Fixture::new();
    fs::write(fixture.output.with_file_name("leftover2.output"), b"x").unwrap();
    let daemon = std::process::id();
    let processes = writer_everywhere(FakeProcess::new());
    let own_handle = FakeProcess::new().writes(EVERY_FILE);
    processes.table().insert(daemon, own_handle);
    let tracker = BackgroundTaskTracker::with_processes(processes.clone());

    let swept = fixture.sweep(&tracker).await;
    let expected = SweptEntry {
        pid: WRITER,
        command: "node".to_string(),
        warning: None,
    };
    assert_eq!(swept, [expected]);
    assert_eq!(processes.alive(), [daemon]);
    assert_eq!(processes.probes()[0].len(), 2);
}

#[tokio::test(start_paused = true)]
async fn a_writer_that_cannot_be_stopped_is_not_counted() {
    let fixture = Fixture::new();
    for writer in [
        FakeProcess::new().protected(),
        FakeProcess::new().unverifiable(),
    ] {
        let tracker = BackgroundTaskTracker::with_processes(writer_everywhere(writer));
        assert!(fixture.sweep(&tracker).await.is_empty());
    }
}

#[tokio::test(start_paused = true)]
async fn a_symlinked_file_or_session_is_never_probed() {
    let file = Fixture::new();
    let target = file.dir.path().join("target.txt");
    fs::rename(&file.output, &target).unwrap();
    symlink(&target, &file.output).unwrap();

    let session = Fixture::new();
    let elsewhere = session.dir.path().join("elsewhere");
    fs::rename(session.session_dir(), &elsewhere).unwrap();
    symlink(&elsewhere, session.session_dir()).unwrap();

    for fixture in [file, session] {
        let processes = writer_everywhere(FakeProcess::new());
        let tracker = BackgroundTaskTracker::with_processes(processes.clone());
        assert!(fixture.sweep(&tracker).await.is_empty());
        assert!(processes.probes().is_empty());
    }
}

#[tokio::test]
async fn the_probe_sees_the_opened_file_even_after_a_rename() {
    let fixture = Fixture::new();
    let output = fixture.output.clone();
    let processes = FakeProcesses::new([]);
    processes.on_probe(move |_, files| {
        fs::rename(&output, output.with_extension("old")).unwrap();
        fs::write(&output, b"replacement").unwrap();
        assert_eq!(fs::read(&files[0]).unwrap(), b"x");
    });
    let tracker = BackgroundTaskTracker::with_processes(processes.clone());
    fixture.sweep(&tracker).await;
    assert_eq!(processes.probes().len(), 1);
}

#[tokio::test]
async fn a_recovered_tasks_file_is_spared_even_after_its_chat_is_removed() {
    let fixture = Fixture::new();
    let processes = writer_everywhere(FakeProcess::new());
    let tracker = BackgroundTaskTracker::with_processes(processes.clone());
    let mut task = start(&tracker, "seed-chat", &fixture);
    task.recovered = Some(true);
    tracker.remove_chat("seed-chat");
    tracker.adopt("side-chat", task);
    tracker.remove_chat("side-chat");

    assert!(fixture.sweep(&tracker).await.is_empty());
    assert!(processes.probes().is_empty());
}

#[tokio::test(start_paused = true)]
async fn another_chats_task_is_stopped_only_if_it_runs_in_the_removed_worktree() {
    let fixture = Fixture::new();
    let inside = fixture.worktree().join("src");
    let colliding = fixture.worktree().with_file_name("my-app-v2");
    for (cwd, owner, swept) in [
        (&inside, "c2", 1),
        (&colliding, "c2", 0),
        (&colliding, "c1", 1),
    ] {
        let writer = FakeProcess::new().working_in(cwd.to_str().unwrap());
        let tracker = BackgroundTaskTracker::with_processes(writer_everywhere(writer));
        start(&tracker, owner, &fixture);
        assert_eq!(
            fixture.sweep(&tracker).await.len(),
            swept,
            "{owner} {cwd:?}"
        );
    }
}
