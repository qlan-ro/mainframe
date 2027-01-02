use super::*;

const STARTED: StartTime = StartTime(1_700_000_000, 42);

fn tunnel_entry(pid: i64) -> ManagedChildEntry {
    ManagedChildEntry {
        pid,
        kind: ManagedChildKind::Tunnel,
        command: "/home/user/.mainframe/bin/bin/cloudflared".to_string(),
        started: STARTED,
        group: false,
        label: format!("preview:{pid}"),
        spawned_at: 1_000,
        folder: None,
    }
}

fn launch_entry(pid: i64) -> ManagedChildEntry {
    launch_entry_named(pid, format!("dev-{pid}"))
}

fn launch_entry_named(pid: i64, name: String) -> ManagedChildEntry {
    ManagedChildEntry {
        pid,
        kind: ManagedChildKind::Launch,
        command: "/opt/homebrew/bin/pnpm".to_string(),
        started: STARTED,
        group: true,
        label: format!("proj:{name}"),
        spawned_at: 2_000,
        folder: None,
    }
}

fn temp_file() -> (tempfile::TempDir, String) {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("managed-children.json");
    (dir, file.to_string_lossy().into_owned())
}

#[tokio::test]
async fn persists_both_kinds_replaces_by_pid_and_removes_only_the_matching_pid() {
    let (_dir, file) = temp_file();
    let registry = FileChildRegistry::new(file.clone());
    registry.add(tunnel_entry(111)).await;
    registry.add(launch_entry(222)).await;
    let renamed = launch_entry_named(222, "second".to_string());
    registry.add(renamed.clone()).await;

    let reopened = FileChildRegistry::new(file);
    assert_eq!(
        reopened.list().await,
        vec![tunnel_entry(111), renamed.clone()]
    );
    reopened.remove(111).await;
    assert_eq!(reopened.list().await, vec![renamed]);
}

#[tokio::test]
async fn does_not_lose_entries_under_concurrent_adds() {
    let (_dir, file) = temp_file();
    let registry = std::sync::Arc::new(FileChildRegistry::new(file));
    let mut handles = vec![];
    for pid in 1..=5 {
        let registry = registry.clone();
        handles.push(tokio::spawn(async move {
            registry.add(launch_entry(pid)).await;
        }));
    }
    for handle in handles {
        handle.await.unwrap();
    }
    let mut pids: Vec<i64> = registry.list().await.into_iter().map(|e| e.pid).collect();
    pids.sort_unstable();
    assert_eq!(pids, vec![1, 2, 3, 4, 5]);
}

#[tokio::test]
async fn reads_a_corrupt_or_old_format_file_as_its_valid_entries() {
    // The pre-generalization format was { pid, label, binPath, spawnedAt };
    // the next one named the child by argv and cwd instead of a start time.
    let stale = serde_json::json!([
        { "pid": 999, "label": "daemon", "binPath": "/x/cloudflared", "spawnedAt": 1 },
        { "pid": 998, "kind": "launch", "command": "/opt/homebrew/bin/pnpm", "args": ["dev"],
          "cwd": "/Users/me/project", "group": true, "label": "proj:dev", "spawnedAt": 1 },
        launch_entry(5),
    ]);
    let cases = [
        ("corrupt", "not json{{{".to_string(), vec![]),
        (
            "old format",
            serde_json::to_string(&stale).unwrap(),
            vec![launch_entry(5)],
        ),
    ];
    for (name, contents, valid) in cases {
        let (_dir, file) = temp_file();
        tokio::fs::write(&file, contents).await.unwrap();
        let registry = FileChildRegistry::new(file);
        assert_eq!(registry.list().await, valid, "{name}");
        registry.add(tunnel_entry(111)).await;
        let mut expected = valid;
        expected.push(tunnel_entry(111));
        assert_eq!(registry.list().await, expected, "{name} after add");
    }
}
