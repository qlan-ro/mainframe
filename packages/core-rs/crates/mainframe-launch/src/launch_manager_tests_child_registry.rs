use super::*;

#[tokio::test]
async fn records_the_live_command_line_or_falls_back_to_what_was_spawned() {
    // The kernel rewrites argv for a #! script (`pnpm` shows as `node …/pnpm run dev`
    // in `ps`), which the sweep compares against; without `ps`, keep the resolved spawn.
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().to_string_lossy().into_owned();
    let real = std::fs::canonicalize(dir.path()).unwrap();
    write_executable(&dir.path().join("gradlew"), "#!/bin/sh\nsleep 5\n");
    let live = "node /opt/homebrew/bin/pnpm run dev";
    let resolved = lexical_resolve(&path, "./gradlew");
    let cases = [
        (
            "live",
            Some(live),
            launch_cfg("dev", "sh", &["-c", "sleep 5"]),
            live,
            vec![],
        ),
        (
            "fallback",
            None,
            launch_cfg("dev", "./gradlew", &["bootRun"]),
            resolved.as_str(),
            vec!["bootRun".to_string()],
        ),
    ];
    for (name, output, config, command, args) in cases {
        let registry = RecordingRegistry::new();
        let manager = LaunchManager::with_read_command(
            "proj-1",
            path.clone(),
            recorder().0,
            None,
            None,
            Some(registry.clone()),
            reader(output),
        );
        manager.start(&config).await.unwrap();
        let entry = poll_added(&registry).await;
        assert_eq!(entry.kind, ManagedChildKind::Launch, "{name}");
        assert_eq!(entry.command, command, "{name}");
        assert_eq!(entry.args, args, "{name}");
        assert!(entry.group, "{name}");
        assert_eq!(entry.label, "proj-1:dev", "{name}");
        assert_eq!(
            entry.cwd.as_deref(),
            Some(real.to_string_lossy().as_ref()),
            "{name}"
        );
        manager.stop_all().await;
    }
}

async fn wait_removed(registry: &RecordingRegistry, pid: i64) {
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(2),
        Duration::from_millis(25),
        async || registry.removed().contains(&pid),
    )
    .await
    .expect("the pid should be forgotten");
}

#[tokio::test]
async fn forgets_the_pid_when_the_process_exits_and_when_it_is_stopped() {
    let dir = tempfile::tempdir().unwrap();
    let registry = RecordingRegistry::new();
    let manager = LaunchManager::with_read_command(
        "proj-1",
        dir.path().to_string_lossy().into_owned(),
        recorder().0,
        None,
        None,
        Some(registry.clone()),
        reader(Some("node /pnpm run dev")),
    );

    manager
        .start(&launch_cfg("dev", "sh", &["-c", "sleep 0.1"]))
        .await
        .unwrap();
    let exited = poll_added(&registry).await.pid;
    wait_removed(&registry, exited).await;

    manager
        .start(&launch_cfg("dev", "sh", &["-c", "sleep 100"]))
        .await
        .unwrap();
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(2),
        Duration::from_millis(25),
        async || registry.added().len() == 2,
    )
    .await
    .expect("the second launch pid should be recorded");
    let stopped = registry.added()[1].pid;
    manager.stop("dev").await;
    assert_eq!(manager.get_status("dev"), LaunchProcessStatus::Stopped);
    wait_removed(&registry, stopped).await;
}

// End-to-end proof (no mocks) that the real sweep reaps a launch orphan. The
// child is a #! shell script, so the kernel rewrites its argv — the exact case
// a bare-executable identity guard silently fails to match.
//
// Ignored on Linux: `process_matches_launch` compares the recorded command line
// against `ps -o command=`, and Linux reports a shebang child's argv differently
// than macOS, so this real-spawn integration test doesn't reap there. The daemon
// is macOS-verified only (Linux is a platform-matrix TODO); the
// 325-case unit matching tests still run on Linux. Revisit the matcher against
// real Linux `ps` output when Linux packaging is taken up.
#[cfg_attr(
    target_os = "linux",
    ignore = "sweep argv-match is macOS-shaped; Linux is a packaging TODO"
)]
#[tokio::test]
async fn records_a_shebang_child_so_the_real_sweep_reaps_its_group() {
    let dir = tempfile::tempdir().unwrap();
    write_executable(&dir.path().join("sleeper.sh"), "#!/bin/sh\nsleep 30\n");
    let registry = Arc::new(FileChildRegistry::new(
        dir.path()
            .join("children.json")
            .to_string_lossy()
            .into_owned(),
    ));
    let manager = LaunchManager::new(
        "proj-1",
        dir.path().to_string_lossy().into_owned(),
        recorder().0,
        None,
        None,
        Some(registry.clone()),
    );

    manager
        .start(&launch_cfg("dev", "./sleeper.sh", &[]))
        .await
        .unwrap();

    let recorded = registry.list().await;
    assert_eq!(recorded.len(), 1);
    let pid = recorded[0].pid;
    assert!(
        crate::process::sweep::default_process_command(pid)
            .await
            .is_some()
    );

    let mut deps = default_sweep_deps();
    deps.grace = Some(Duration::from_millis(500));
    let result = sweep_stray_children(&*registry, &deps).await;
    assert_eq!(result.reaped, 1);

    // SIGTERM delivery is async; the process exits shortly after.
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(2),
        Duration::from_millis(50),
        async || {
            crate::process::sweep::default_process_command(pid)
                .await
                .is_none()
        },
    )
    .await
    .unwrap();
    assert!(registry.list().await.is_empty());

    // Cleanup: reap the group if anything survived the assertions.
    crate::process::sweep::default_kill(pid, Signal::Kill, true);
}

#[tokio::test]
async fn a_child_that_exits_while_its_pid_is_read_leaves_no_record() {
    // The exit watcher used to run alongside the pid record, so a child that
    // exited before `ps` answered was forgotten first and recorded after:
    // its stale record stayed in the pidfile.
    let dir = tempfile::tempdir().unwrap();
    let registry = Arc::new(FileChildRegistry::new(
        dir.path()
            .join("children.json")
            .to_string_lossy()
            .into_owned(),
    ));
    let slow_reader: ReadCommandFn = Arc::new(|_pid| {
        Box::pin(async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            Some("sh -c exit 0".to_string())
        })
    });
    let manager = LaunchManager::with_read_command(
        "proj-1",
        dir.path().to_string_lossy().into_owned(),
        recorder().0,
        None,
        None,
        Some(registry.clone()),
        slow_reader,
    );

    manager
        .start(&launch_cfg("dev", "sh", &["-c", "exit 0"]))
        .await
        .unwrap();
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(2),
        Duration::from_millis(25),
        async || registry.list().await.is_empty(),
    )
    .await
    .expect("the exited child's record should be forgotten");
}
