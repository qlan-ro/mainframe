use super::*;
use mainframe_types::background_task::{BackgroundTaskToolName, BackgroundTaskUsage};

const CHAT: &str = "chat-a";
const SPOOL_FILE: &str = "/tmp/spool/task-1.output";

fn seed(id: &str, kind: BackgroundWorkKind) -> TaskSeed {
    TaskSeed {
        id: id.to_string(),
        kind,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "tu-1".to_string(),
        command: "pnpm dev".to_string(),
        description: "dev server".to_string(),
        workflow_name: None,
    }
}

fn start(tracker: &BackgroundTaskTracker, chat_id: &str, id: &str) -> BackgroundTask {
    let seed = seed(id, BackgroundWorkKind::Bash);
    tracker.start(chat_id, seed, SPOOL_FILE.to_string())
}

fn ending(status: BackgroundTaskStatus) -> TerminalUpdate {
    TerminalUpdate {
        status,
        output_path: String::new(),
        summary: "done".to_string(),
        usage: None,
    }
}

fn ids(mut tasks: Vec<BackgroundTask>) -> Vec<String> {
    tasks.sort_by(|a, b| a.id.cmp(&b.id));
    tasks.into_iter().map(|task| task.id).collect()
}

/// `"<kind> <task id>"` for every event since the last call.
fn drain(events: &mut broadcast::Receiver<TaskEvent>) -> Vec<String> {
    let mut seen = Vec::new();
    while let Ok(event) = events.try_recv() {
        let (kind, chat_id, task) = match event {
            TaskEvent::Started { chat_id, task } => ("started", chat_id, task),
            TaskEvent::Updated { chat_id, task } => ("updated", chat_id, task),
            TaskEvent::Ended { chat_id, task } => ("ended", chat_id, task),
            TaskEvent::Abandoned { chat_id, task } => ("abandoned", chat_id, task),
        };
        assert_eq!(chat_id, CHAT);
        seen.push(format!("{kind} {}", task.id));
    }
    seen.sort_unstable();
    seen
}

#[test]
fn a_task_starts_running_and_ends_once() {
    let tracker = BackgroundTaskTracker::new();
    let mut events = tracker.subscribe();
    assert!(
        tracker
            .end(CHAT, "task-1", ending(BackgroundTaskStatus::Completed))
            .is_none()
    );

    let started = start(&tracker, CHAT, "task-1");
    assert_eq!(started.status, BackgroundTaskStatus::Running);
    assert_eq!(drain(&mut events), ["started task-1"]);

    let usage = BackgroundTaskUsage {
        total_tokens: 100,
        tool_uses: 1,
        duration_ms: 1000,
    };
    let update = TerminalUpdate {
        output_path: "/reported/by/the/cli.output".to_string(),
        usage: Some(usage.clone()),
        ..ending(BackgroundTaskStatus::Completed)
    };
    let ended = tracker.end(CHAT, "task-1", update).unwrap();
    assert_eq!(ended.status, BackgroundTaskStatus::Completed);
    let path = ended.output_path.as_deref();
    assert_eq!(path, Some("/reported/by/the/cli.output"));
    assert_eq!(ended.usage, Some(usage));
    assert!(ended.ended_at >= Some(started.started_at));

    let again = tracker.end(CHAT, "task-1", ending(BackgroundTaskStatus::Failed));
    assert_eq!(again, Some(ended.clone()));
    assert_eq!(tracker.get(CHAT, "task-1"), Some(ended));
    assert_eq!(drain(&mut events), ["ended task-1"]);
}

#[test]
fn an_end_without_a_path_keeps_the_one_recorded_at_start() {
    let tracker = BackgroundTaskTracker::new();
    start(&tracker, CHAT, "task-1");
    let ended = tracker.end(CHAT, "task-1", ending(BackgroundTaskStatus::Stopped));
    assert_eq!(ended.unwrap().output_path.as_deref(), Some(SPOOL_FILE));
}

#[test]
fn chats_are_isolated_and_list_live_holds_only_running_tasks() {
    let tracker = BackgroundTaskTracker::new();
    start(&tracker, CHAT, "a1");
    start(&tracker, CHAT, "a2");
    start(&tracker, "chat-b", "b1");
    tracker.end(CHAT, "a1", ending(BackgroundTaskStatus::Completed));
    assert_eq!(ids(tracker.list(CHAT)), ["a1", "a2"]);
    assert_eq!(ids(tracker.list_live(CHAT)), ["a2"]);
    assert_eq!(ids(tracker.list_live("chat-b")), ["b1"]);

    tracker.remove_chat(CHAT);
    assert!(tracker.list(CHAT).is_empty());
    assert_eq!(ids(tracker.list("chat-b")), ["b1"]);
}

#[test]
fn running_bash_lists_every_chats_running_shell_tasks() {
    let tracker = BackgroundTaskTracker::new();
    let agent = seed("agent", BackgroundWorkKind::Agent);
    tracker.start(CHAT, agent, SPOOL_FILE.to_string());
    assert!(!tracker.has_running_bash());

    start(&tracker, CHAT, "a1");
    start(&tracker, CHAT, "a2");
    start(&tracker, "chat-b", "b1");
    tracker.end(CHAT, "a2", ending(BackgroundTaskStatus::Completed));
    let running = tracker.running_bash().into_iter();
    let mut running: Vec<_> = running.map(|(chat, task)| (chat, task.id)).collect();
    running.sort_unstable();
    let expected = [(CHAT, "a1"), ("chat-b", "b1")];
    assert_eq!(running, expected.map(|(a, b)| (a.to_owned(), b.to_owned())));
    assert!(tracker.has_running_bash());
}

#[test]
fn re_registering_a_running_task_keeps_its_start_and_workflow_run() {
    let tracker = BackgroundTaskTracker::new();
    let first = TaskSeed {
        workflow_name: Some("release".to_string()),
        ..seed("wf", BackgroundWorkKind::Workflow)
    };
    let first = tracker.start(CHAT, first, "/p/first".to_string());
    tracker.link_run_id(CHAT, "wf", "run-1", None);
    let mut events = tracker.subscribe();

    let second = TaskSeed {
        description: "second".to_string(),
        ..seed("wf", BackgroundWorkKind::Workflow)
    };
    let task = tracker.start(CHAT, second, "/p/second".to_string());
    assert_eq!(task.started_at, first.started_at);
    assert_eq!(task.run_id.as_deref(), Some("run-1"));
    assert_eq!(task.workflow_name.as_deref(), Some("release"));
    assert_eq!(task.description, "second");
    assert_eq!(task.output_path.as_deref(), Some("/p/second"));
    assert_eq!(tracker.list(CHAT), [task]);
    assert_eq!(drain(&mut events), ["updated wf"]);
}

#[test]
fn starting_an_ended_task_again_is_a_new_run() {
    let tracker = BackgroundTaskTracker::new();
    start(&tracker, CHAT, "reuse");
    tracker.link_run_id(CHAT, "reuse", "run-1", None);
    tracker.end(CHAT, "reuse", ending(BackgroundTaskStatus::Stopped));
    let mut events = tracker.subscribe();
    let task = start(&tracker, CHAT, "reuse");
    assert_eq!(task.status, BackgroundTaskStatus::Running);
    assert_eq!(
        (task.run_id, task.summary, task.ended_at),
        (None, None, None)
    );
    assert_eq!(drain(&mut events), ["started reuse"]);
}

#[test]
fn adopting_a_known_task_changes_nothing() {
    let tracker = BackgroundTaskTracker::new();
    let live = start(&tracker, CHAT, "task-1");
    let mut events = tracker.subscribe();
    let recovered = BackgroundTask {
        recovered: Some(true),
        status: BackgroundTaskStatus::Stopped,
        output_path: Some("/recovered".to_string()),
        ..live.clone()
    };
    tracker.adopt(CHAT, recovered);
    assert_eq!(tracker.get(CHAT, "task-1"), Some(live));
    assert!(!tracker.is_recovered_output("/recovered"));
    assert!(drain(&mut events).is_empty());
}

#[test]
fn end_all_running_abandons_what_runs_and_leaves_the_rest() {
    let tracker = BackgroundTaskTracker::new();
    start(&tracker, CHAT, "done");
    tracker.end(CHAT, "done", ending(BackgroundTaskStatus::Completed));
    start(&tracker, CHAT, "r1");
    let recovered = BackgroundTask {
        id: "recovered".to_string(),
        recovered: Some(true),
        ..start(&tracker, CHAT, "r2")
    };
    tracker.adopt(CHAT, recovered);
    let mut events = tracker.subscribe();

    tracker.end_all_running(CHAT);
    tracker.end_all_running("chat-unknown");
    assert_eq!(ids(tracker.list_live(CHAT)), ["recovered"]);
    let done = tracker.get(CHAT, "done").unwrap();
    assert_eq!(done.status, BackgroundTaskStatus::Completed);
    assert_eq!(drain(&mut events), ["abandoned r1", "abandoned r2"]);
}

#[test]
fn link_run_id_updates_a_known_task_once() {
    let tracker = BackgroundTaskTracker::new();
    start(&tracker, CHAT, "task-1");
    let mut events = tracker.subscribe();
    tracker.link_run_id(CHAT, "unknown", "run-1", None);
    tracker.link_run_id("chat-unknown", "task-1", "run-1", None);
    assert!(drain(&mut events).is_empty());

    let name = Some("release".to_string());
    tracker.link_run_id(CHAT, "task-1", "run-1", name.clone());
    tracker.link_run_id(CHAT, "task-1", "run-1", None);
    let task = tracker.get(CHAT, "task-1").unwrap();
    assert_eq!(task.run_id.as_deref(), Some("run-1"));
    assert_eq!(task.workflow_name, name);
    assert_eq!(drain(&mut events), ["updated task-1"]);
}

#[test]
fn a_waited_on_task_moves_to_the_background_once() {
    let tracker = BackgroundTaskTracker::new();
    let seed = seed("task-1", BackgroundWorkKind::Bash);
    let task = tracker.start_foreground(CHAT, seed, SPOOL_FILE.to_string());
    assert!(task.foreground);
    start(&tracker, CHAT, "task-2");
    let mut events = tracker.subscribe();
    tracker.move_to_background(CHAT, "task-2");
    tracker.move_to_background(CHAT, "unknown");
    assert!(drain(&mut events).is_empty());

    tracker.move_to_background(CHAT, "task-1");
    tracker.move_to_background(CHAT, "task-1");
    assert!(!tracker.get(CHAT, "task-1").unwrap().foreground);
    assert_eq!(drain(&mut events), ["updated task-1"]);
}

#[test]
fn concurrent_ends_of_one_task_emit_a_single_ended() {
    for _ in 0..50 {
        let tracker = BackgroundTaskTracker::new();
        start(&tracker, CHAT, "t1");
        let mut events = tracker.subscribe();
        let barrier = std::sync::Barrier::new(8);
        let end = |ender: usize| {
            barrier.wait();
            let update = TerminalUpdate {
                summary: format!("ender {ender}"),
                ..ending(BackgroundTaskStatus::Stopped)
            };
            tracker.end(CHAT, "t1", update).unwrap().summary
        };
        let summaries: Vec<_> = std::thread::scope(|scope| {
            let enders: Vec<_> = (0..8).map(|i| scope.spawn(move || end(i))).collect();
            enders.into_iter().map(|e| e.join().unwrap()).collect()
        });
        assert_eq!(drain(&mut events), ["ended t1"]);
        // Every caller sees the winning end, and the stored task matches it.
        let winner = tracker.get(CHAT, "t1").unwrap().summary;
        assert!(summaries.iter().all(|summary| *summary == winner));
    }
}
