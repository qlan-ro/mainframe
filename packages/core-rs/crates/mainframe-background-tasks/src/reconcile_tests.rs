use super::*;
use crate::process::LsofError;
use crate::process::fake::{FakeProcess, FakeProcesses};
use crate::tracker::{TaskEvent, TaskSeed};
use std::fs;
use std::os::unix::fs::symlink;
use std::path::PathBuf;
use std::sync::Arc;
use tempfile::TempDir;

const CHAT: &str = "chat-sess1";
const TASK: &str = "tkid01";

// Build from JSON so only the required fields and the ones reconcile reads
// need spelling out.
fn make_chat(session: &str) -> Chat {
    serde_json::from_value(serde_json::json!({
        "id": format!("chat-{session}"),
        "adapterId": "claude",
        "projectId": "p1",
        "claudeSessionId": session,
        "status": "active",
        "createdAt": "2026-07-08T00:00:00.000Z",
        "updatedAt": "2026-07-08T00:00:00.000Z",
        "totalCost": 0.0,
        "totalTokensInput": 0,
        "totalTokensOutput": 0,
        "lastContextTokensInput": 0,
    }))
    .unwrap()
}

/// A project whose directory name the CLI has to escape, a spool root, and a
/// tracker over a fake process table.
struct Fixture {
    dir: TempDir,
    project: PathBuf,
    cwd_segment: String,
    processes: Arc<FakeProcesses>,
    tracker: BackgroundTaskTracker,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("my_app v2");
        fs::create_dir(&project).unwrap();
        let real_project = fs::canonicalize(&project).unwrap();
        let real_project = real_project.to_str().unwrap();
        let processes = FakeProcesses::new([]);
        Self {
            cwd_segment: real_project.replace(['/', '.', '_', ' '], "-"),
            tracker: BackgroundTaskTracker::with_processes(processes.clone()),
            project,
            processes,
            dir,
        }
    }

    fn root(&self) -> PathBuf {
        self.dir.path().join("spool")
    }

    /// Write `<root>/<segment>/<session>/tasks/<file>`, returning its path.
    fn spool(&self, segment: &str, session: &str, file: &str) -> String {
        let tasks = self.root().join(segment).join(session).join("tasks");
        fs::create_dir_all(&tasks).unwrap();
        let output = tasks.join(file);
        fs::write(&output, b"output-bytes").unwrap();
        output.to_str().unwrap().to_owned()
    }

    fn spool_task(&self) -> String {
        let file = format!("{TASK}.output");
        self.spool(&self.cwd_segment, "sess1", &file)
    }

    async fn reconcile(&self, chats: Vec<Chat>) {
        let project = self.project.to_str().unwrap().to_owned();
        let snapshot = ReconcileSnapshot {
            chats,
            project_paths: HashMap::from([("p1".to_string(), project)]),
        };
        reconcile_under(&self.tracker, snapshot, &self.root()).await;
    }
}

#[tokio::test]
async fn a_task_is_running_only_while_something_writes_its_file() {
    let fixture = Fixture::new();
    let running = fixture.spool_task();
    let stopped = fixture.spool(&fixture.cwd_segment, "sess2", "tkid02.output");
    let writer = FakeProcess::new().writes(&running);
    fixture.processes.table().insert(777, writer);
    let mut events = fixture.tracker.subscribe();
    fixture
        .reconcile(vec![make_chat("sess1"), make_chat("sess2")])
        .await;

    let task = fixture.tracker.get(CHAT, TASK).unwrap();
    assert_eq!(task.status, BackgroundTaskStatus::Running);
    assert_eq!(task.recovered, Some(true));
    assert_eq!(task.output_path.as_deref(), Some(running.as_str()));
    assert_eq!(task.ended_at, None);
    assert_eq!(task.command, "Background command (from before restart)");
    let created = fs::metadata(&running).unwrap();
    let created = created.created().or_else(|_| created.modified()).unwrap();
    assert_eq!(Some(task.started_at), time_ms(Ok(created)));

    let task = fixture.tracker.get("chat-sess2", "tkid02").unwrap();
    assert_eq!(task.status, BackgroundTaskStatus::Stopped);
    let modified = mtime_ms(&fs::metadata(stopped).unwrap());
    assert_eq!(task.ended_at, Some(modified));
    let summary = task.summary.as_deref();
    assert_eq!(summary, Some("recovered after daemon restart"));

    let mut kinds = Vec::new();
    while let Ok(event) = events.try_recv() {
        kinds.push(match event {
            TaskEvent::Started { chat_id, .. } => format!("started {chat_id}"),
            TaskEvent::Updated { chat_id, .. } => format!("updated {chat_id}"),
            TaskEvent::Ended { chat_id, .. } => format!("ended {chat_id}"),
            TaskEvent::Abandoned { chat_id, .. } => format!("abandoned {chat_id}"),
        });
    }
    kinds.sort_unstable();
    assert_eq!(kinds, ["ended chat-sess2", "started chat-sess1"]);
    assert_eq!(
        fixture.processes.probes().len(),
        1,
        "one probe for all files"
    );
}

#[tokio::test]
async fn files_that_are_not_this_chats_task_output_are_ignored() {
    let fixture = Fixture::new();
    let segment = &fixture.cwd_segment;
    fixture.spool(segment, "sess-unknown", "tkid01.output");
    fixture.spool("-another-project", "sess1", "tkid02.output");
    fixture.spool(segment, "sess1", "BAD..ID.output");
    let link = PathBuf::from(fixture.spool(segment, "sess1", "tkid03.output"));
    fs::remove_file(&link).unwrap();
    symlink(fixture.dir.path().join("target.txt"), &link).unwrap();
    fs::write(fixture.dir.path().join("target.txt"), b"x").unwrap();
    let outside = fixture.dir.path().join("elsewhere");
    fs::create_dir_all(outside.join("tasks")).unwrap();
    fs::write(outside.join("tasks/tkid04.output"), b"x").unwrap();
    symlink(&outside, fixture.root().join(segment).join("sess2")).unwrap();

    fixture
        .reconcile(vec![make_chat("sess1"), make_chat("sess2")])
        .await;
    assert!(fixture.tracker.list(CHAT).is_empty());
    assert!(fixture.tracker.list("chat-sess2").is_empty());
}

#[tokio::test]
async fn a_workflow_is_not_recovered_as_a_shell_command() {
    let fixture = Fixture::new();
    fixture.spool(&fixture.cwd_segment, "sess1", "w9m012kr4.output");
    fixture.spool(&fixture.cwd_segment, "sess1", "bi9sup9y8.output");
    fixture.reconcile(vec![make_chat("sess1")]).await;
    let tasks = fixture.tracker.list(CHAT).into_iter();
    assert_eq!(tasks.map(|task| task.id).collect::<Vec<_>>(), ["bi9sup9y8"]);
}

#[tokio::test]
async fn an_archived_chats_tasks_are_not_recovered() {
    let fixture = Fixture::new();
    fixture.spool_task();
    let mut chat = make_chat("sess1");
    chat.status = ChatStatus::Archived;
    fixture.reconcile(vec![chat]).await;
    assert!(fixture.tracker.list(CHAT).is_empty());
}

#[tokio::test]
async fn nothing_is_recovered_as_stopped_on_a_failed_probe() {
    let fixture = Fixture::new();
    fixture.spool_task();
    fixture.processes.fail_probes_from(0, LsofError::TimedOut);
    fixture.reconcile(vec![make_chat("sess1")]).await;
    assert!(fixture.tracker.list(CHAT).is_empty());
}

#[tokio::test]
async fn a_task_the_cli_reported_meanwhile_keeps_its_live_entry() {
    let fixture = Fixture::new();
    let seed = TaskSeed {
        id: TASK.to_string(),
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "tool-1".to_string(),
        command: "pnpm dev".to_string(),
        description: String::new(),
        workflow_name: None,
    };
    let live = fixture.tracker.start(CHAT, seed, fixture.spool_task());
    fixture.reconcile(vec![make_chat("sess1")]).await;
    assert_eq!(fixture.tracker.get(CHAT, TASK), Some(live));
}

#[tokio::test]
async fn commands_come_from_the_transcript_even_past_a_damaged_line() {
    let fixture = Fixture::new();
    fixture.spool_task();
    fixture.spool(&fixture.cwd_segment, "sess1", "tkid02.output");
    let transcript = fixture.dir.path().join("sess1.jsonl");
    let calls = r#"{"type":"assistant","sessionId":"sess1","message":{"content":[{"type":"tool_use","id":"tool-1","name":"Bash","input":{"command":"sleep 30"}},{"type":"tool_use","id":"tool-2","name":"Bash","input":{"command":"sleep 60","description":"Second command"}}]}}"#;
    let launches = r#"{"type":"user","sessionId":"sess1","message":{"content":[{"type":"tool_result","tool_use_id":"tool-1","content":"Command running in background with ID: tkid01. Output is being written to: fixture"},{"type":"tool_result","tool_use_id":"tool-2","content":"Command running in background with ID: tkid02. Output is being written to: fixture"}]},"toolUseResult":{"backgroundTaskId":"tkid01"}}"#;
    let lines = [calls.as_bytes(), b"\"Bash\" \xff\xfe", launches.as_bytes()];
    fs::write(&transcript, lines.join(&b'\n')).unwrap();
    let mut chat = make_chat("sess1");
    chat.session_file_path = Some(transcript.to_str().unwrap().to_owned());

    fixture.reconcile(vec![chat]).await;
    let task = fixture.tracker.get(CHAT, TASK).unwrap();
    assert_eq!(task.command, "sleep 30");
    assert_eq!(task.tool_use_id, "tool-1");
    let second = fixture.tracker.get(CHAT, "tkid02").unwrap();
    assert_eq!(second.description, "Second command");
}
