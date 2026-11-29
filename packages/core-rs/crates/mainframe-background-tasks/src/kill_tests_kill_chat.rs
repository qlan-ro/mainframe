use super::*;

#[tokio::test(start_paused = true)]
async fn cli_path_stop_task_succeeds_transitions_to_stopped() {
    let tracker = BackgroundTaskTracker::new();
    record_tree_kill(&tracker);
    seed(
        &tracker,
        "c1",
        "t1",
        "/tmp/claude-501/-x/sess/tasks/t1.output",
    );
    seed(
        &tracker,
        "c1",
        "t2",
        "/tmp/claude-501/-x/sess/tasks/t2.output",
    );
    let session = MockSession {
        result: StopResult {
            ok: true,
            error: None,
        },
        called: Arc::new(Mutex::new(false)),
    };
    let out = kill_chat(&tracker, Some(&session), None, "/tmp/claude-501").await;
    let mut killed: Vec<String> = out.killed.iter().map(|k| k.task_id.clone()).collect();
    killed.sort();
    assert_eq!(killed, vec!["t1", "t2"]);
    assert!(out.failed.is_empty());
    assert!(tracker.list_live("c1").is_empty());
}

#[tokio::test(start_paused = true)]
async fn os_path_no_session_lsof_writer_kill_preserves_descendant_warning() {
    let tracker = BackgroundTaskTracker::new();
    set_lsof_queue(&tracker, vec![Canned::Writers(vec![321]), Canned::Empty]);
    mock_stable_identity(&tracker);
    set_tree_kill_for_tests(
        &tracker.process,
        Arc::new(|pid, _| {
            assert_eq!(pid, 321);
            Box::pin(async {
                Err(os::TreeKillError {
                    root_failed: false,
                    detail: "pid 322: process identity could not be verified".into(),
                })
            })
        }),
    );
    seed(
        &tracker,
        "c1",
        "t1",
        "/tmp/claude-501/-x/sess/tasks/t1.output",
    );
    let out = kill_chat(&tracker, None, None, "/tmp/claude-501").await;
    assert_eq!(
        out.killed,
        vec![KilledEntry {
            task_id: "t1".to_string(),
            via: Via::Signal,
            warning: Some("SIGTERM: pid 322: process identity could not be verified; SIGKILL: pid 322: process identity could not be verified".into()),
        }]
    );
    assert_eq!(
        tracker.get("c1", "t1").unwrap().status,
        BackgroundTaskStatus::Stopped
    );
}

#[tokio::test(start_paused = true)]
async fn os_path_no_writer_no_session_stays_running_reported_failed() {
    let tracker = BackgroundTaskTracker::new();
    set_lsof_constant(&tracker, vec![]);
    record_tree_kill(&tracker);
    seed(
        &tracker,
        "c1",
        "t1",
        "/tmp/claude-501/-x/sess/tasks/t1.output",
    );
    let out = kill_chat(&tracker, None, None, "/tmp/claude-501").await;
    assert_eq!(
        out.failed,
        vec![FailedEntry {
            task_id: "t1".to_string(),
            error: KillError::Unreachable { stop_error: None },
        }]
    );
    assert_eq!(
        tracker.get("c1", "t1").unwrap().status,
        BackgroundTaskStatus::Running
    );
}

#[tokio::test]
async fn discard_skips_recovered_tasks() {
    let tracker = BackgroundTaskTracker::new();
    seed_recovered(&tracker, "c1", "recovered", "/unused");
    let session = MockSession {
        result: StopResult {
            ok: true,
            error: None,
        },
        called: Arc::new(Mutex::new(false)),
    };
    let result = kill_chat(&tracker, Some(&session), None, "").await;
    assert!(!*session.called.lock_recover());
    assert_eq!(result, KillTasksForChatResult::default());
}
