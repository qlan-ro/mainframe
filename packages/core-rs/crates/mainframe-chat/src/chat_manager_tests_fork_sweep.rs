//! `ChatManager::sweep_unreferenced_fork_snapshots` removes a snapshot directory no
//! chat's `pending_fork` references. A child module of `tests`, so it sees
//! `tests`' private `FakeDeps`.

use super::*;

fn pending_for(snapshot_dir: &str) -> PendingForkState {
    PendingForkState {
        fork_source: ForkSource {
            source_session_id: "parent-session".to_string(),
            resume_path: Some(format!("{snapshot_dir}/parent-session.jsonl")),
            last_turn_id: None,
        },
        snapshot_dir: snapshot_dir.to_string(),
        provisional_title: "Untitled (fork)".to_string(),
    }
}

#[tokio::test]
async fn removes_a_snapshot_dir_no_chat_references() {
    let root = tempfile::tempdir().unwrap();
    let orphan = root.path().join("orphan-1");
    std::fs::create_dir_all(&orphan).unwrap();

    let deps = FakeDeps::arc();
    deps.set_fork_snapshots_dir(&root.path().to_string_lossy());
    let mgr = ChatManager::new(deps);

    mgr.sweep_unreferenced_fork_snapshots().await;

    assert!(!orphan.exists());
}

#[tokio::test]
async fn removes_only_unreferenced_snapshots_in_a_mixed_root() {
    let root = tempfile::tempdir().unwrap();
    let kept = root.path().join("kept-1");
    let orphan = root.path().join("orphan-1");
    std::fs::create_dir(&kept).unwrap();
    std::fs::create_dir(&orphan).unwrap();
    let kept_str = kept.to_string_lossy().into_owned();

    let mut chat = test_chat("fork-1");
    chat.vendor_session_id = None;
    let deps = FakeDeps::with_chats(vec![chat]);
    deps.set_fork_snapshots_dir(&root.path().to_string_lossy());
    deps.set_pending_fork("fork-1", pending_for(&kept_str));
    let mgr = ChatManager::new(deps);

    mgr.sweep_unreferenced_fork_snapshots().await;

    assert!(kept.exists());
    assert!(!orphan.exists());
}

#[tokio::test]
async fn missing_and_empty_roots_skip_the_chat_store() {
    let root = tempfile::tempdir().unwrap();
    let missing_root = root.path().join("never-created");

    for (case, path) in [("missing", missing_root.as_path()), ("empty", root.path())] {
        let deps = FakeDeps::arc();
        deps.set_fork_snapshots_dir(&path.to_string_lossy());
        *deps.store.list_failure.lock().unwrap() = Some("list failed".into());
        let mgr = ChatManager::new(deps.clone());

        mgr.sweep_unreferenced_fork_snapshots().await;

        assert!(
            deps.events().is_empty(),
            "{case} root triggered a storage error"
        );
    }
    assert!(!missing_root.exists());
}

#[tokio::test]
async fn a_failed_chat_list_leaves_snapshots_untouched() {
    let root = tempfile::tempdir().unwrap();
    let snapshot = root.path().join("snapshot");
    std::fs::create_dir(&snapshot).unwrap();
    let deps = FakeDeps::arc();
    deps.set_fork_snapshots_dir(&root.path().to_string_lossy());
    *deps.store.list_failure.lock().unwrap() = Some("list failed".into());
    let mgr = ChatManager::new(deps.clone());

    mgr.sweep_unreferenced_fork_snapshots().await;

    assert!(snapshot.exists());
    assert!(matches!(
        deps.events().as_slice(),
        [mainframe_types::events::DaemonEvent::Error { .. }]
    ));
}
