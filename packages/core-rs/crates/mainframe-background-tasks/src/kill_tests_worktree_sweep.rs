use super::*;

#[tokio::test(start_paused = true)]
async fn worktree_sweep_rejects_symlinked_spool_files() {
    let tracker = BackgroundTaskTracker::new();
    let lsof_calls = Arc::new(Mutex::new(0usize));
    let lsof_calls2 = lsof_calls.clone();
    set_lsof_for_tests(
        &tracker.process,
        Arc::new(move |_path| {
            *lsof_calls2.lock_recover() += 1;
            Box::pin(async { Ok(String::new()) })
        }),
    );
    record_tree_kill(&tracker);
    let fx = build_sweep_fixture(true);
    let out = kill_chat(&tracker, None, Some(&fx.worktree_path), &fx.spool_root).await;
    assert_eq!(*lsof_calls.lock_recover(), 0);
    assert!(out.swept.is_empty());
}

#[tokio::test(start_paused = true)]
async fn worktree_sweep_kills_writer_pids_filters_daemon_pid() {
    let tracker = BackgroundTaskTracker::new();
    let daemon_pid = std::process::id();
    set_lsof_constant(&tracker, vec![999, daemon_pid]);
    let tk = record_tree_kill(&tracker);
    set_ps_comm_for_tests(
        &tracker.process,
        Arc::new(|_pid| Box::pin(async { "ps".to_string() })),
    );
    let fx = build_sweep_fixture(false);
    let out = kill_chat(&tracker, None, Some(&fx.worktree_path), &fx.spool_root).await;
    let calls = tk_calls(&tk);
    assert!(calls.iter().any(|(p, _)| *p == 999));
    assert!(!calls.iter().any(|(p, _)| *p == daemon_pid));
    assert!(out.swept.iter().any(|s| s.pid == 999));
}

/// A sweep whose tree signals fail for a descendant, and for the writer
/// itself when `root_failed`.
async fn sweep_with_tree_kill_failure(root_failed: bool) -> KillTasksForChatResult {
    let tracker = BackgroundTaskTracker::new();
    set_lsof_constant(&tracker, vec![999]);
    mock_stable_identity(&tracker);
    set_tree_kill_for_tests(
        &tracker.process,
        Arc::new(move |_pid, _signal| {
            Box::pin(async move {
                Err(os::TreeKillError {
                    root_failed,
                    detail: "pid 1001: Operation not permitted".to_string(),
                })
            })
        }),
    );
    set_ps_comm_for_tests(
        &tracker.process,
        Arc::new(|_pid| Box::pin(async { "node".to_string() })),
    );
    let fx = build_sweep_fixture(false);
    kill_chat(&tracker, None, Some(&fx.worktree_path), &fx.spool_root).await
}

#[tokio::test(start_paused = true)]
async fn worktree_sweep_counts_a_killed_writer_whose_descendant_refused_the_signal() {
    let out = sweep_with_tree_kill_failure(false).await;
    let swept: Vec<_> = out
        .swept
        .iter()
        .map(|s| (s.pid, s.command.as_str()))
        .collect();
    assert_eq!(swept, vec![(999, "node")]);
}

#[tokio::test(start_paused = true)]
async fn worktree_sweep_does_not_count_a_writer_it_could_not_signal() {
    let out = sweep_with_tree_kill_failure(true).await;
    assert!(out.swept.is_empty());
}

#[tokio::test]
async fn worktree_sweep_skips_a_linked_session_directory() {
    let tracker = BackgroundTaskTracker::new();
    set_lsof_for_tests(
        &tracker.process,
        Arc::new(|_| panic!("unexpected writer probe")),
    );
    let fx = build_sweep_fixture(false);
    let encoded = encode_cwd_segment(
        &fs::canonicalize(&fx.worktree_path)
            .unwrap()
            .to_string_lossy(),
    );
    let session = Path::new(&fx.spool_root).join(encoded).join("sess-a");
    let sibling = Path::new(&fx.spool_root).join("another-worktree");
    fs::rename(&session, &sibling).unwrap();
    std::os::unix::fs::symlink(sibling, session).unwrap();
    let result = kill_chat(&tracker, None, Some(&fx.worktree_path), &fx.spool_root).await;
    assert!(result.swept.is_empty());
}

#[tokio::test]
async fn worktree_sweep_probes_the_file_it_opened_even_after_a_rename() {
    let tracker = BackgroundTaskTracker::new();
    let fx = build_sweep_fixture(false);
    let encoded = encode_cwd_segment(
        &fs::canonicalize(&fx.worktree_path)
            .unwrap()
            .to_string_lossy(),
    );
    let file = Path::new(&fx.spool_root)
        .join(encoded)
        .join("sess-a/tasks/leftover.output");
    let called = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let observed = called.clone();
    set_lsof_for_tests(
        &tracker.process,
        Arc::new(move |probe| {
            fs::rename(&file, file.with_extension("old")).unwrap();
            fs::write(&file, b"replacement").unwrap();
            assert_eq!(fs::read(probe).unwrap(), b"x");
            observed.store(true, std::sync::atomic::Ordering::Relaxed);
            Box::pin(async { Ok(String::new()) })
        }),
    );
    kill_chat(&tracker, None, Some(&fx.worktree_path), &fx.spool_root).await;
    assert!(called.load(std::sync::atomic::Ordering::Relaxed));
}

#[tokio::test]
async fn parent_discard_sweep_skips_recovered_output_after_side_chat_removal() {
    let tracker = BackgroundTaskTracker::new();
    let fx = build_sweep_fixture(false);
    let worktree = fs::canonicalize(&fx.worktree_path).unwrap();
    let encoded = encode_cwd_segment(&worktree.to_string_lossy());
    let file = Path::new(&fx.spool_root)
        .join(encoded)
        .join("sess-a/tasks/leftover.output");
    seed_recovered(&tracker, "side-chat", "leftover", file.to_str().unwrap());
    tracker.remove_chat("side-chat");
    assert!(tracker.list_live("side-chat").is_empty());
    set_lsof_for_tests(
        &tracker.process,
        Arc::new(|_| panic!("unexpected writer probe")),
    );

    let result = kill_chat(&tracker, None, Some(&fx.worktree_path), &fx.spool_root).await;
    assert_eq!(result, KillTasksForChatResult::default());
}
