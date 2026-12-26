use super::*;
use mainframe_runtime::process::identity;
use std::sync::atomic::{AtomicUsize, Ordering};

fn started_of(pid: i64) -> Option<identity::StartTime> {
    let info = identity::inspect(u32::try_from(pid).ok()?).ok()??;
    Some(info.identity.started)
}

#[tokio::test]
async fn records_the_spawned_child_by_its_start_time() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().to_string_lossy().into_owned();
    write_executable(&dir.path().join("gradlew"), "#!/bin/sh\nsleep 5\n");
    let registry = RecordingRegistry::new();
    let manager = LaunchManager::new(
        "proj-1",
        path.clone(),
        recorder().0,
        None,
        None,
        Some(registry.clone()),
    );
    manager
        .start(&launch_cfg("dev", "./gradlew", &["bootRun"]))
        .await
        .unwrap();
    let entry = poll_added(&registry).await;
    assert_eq!(Some(entry.started), started_of(entry.pid));
    assert_eq!(entry.kind, ManagedChildKind::Launch);
    assert_eq!(entry.command, lexical_resolve(&path, "./gradlew"));
    assert!(entry.group);
    assert_eq!(entry.label, "proj-1:dev");
    manager.stop_all().await;
}

async fn wait_removed(registry: &RecordingRegistry, pid: i64) {
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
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
    let manager = LaunchManager::new(
        "proj-1",
        dir.path().to_string_lossy().into_owned(),
        recorder().0,
        None,
        None,
        Some(registry.clone()),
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
        Duration::from_secs(20),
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

// End-to-end proof (no mocks) that the real sweep reaps a launch orphan whose
// command line changed after its pid was recorded, as `npm` does when it sets
// its process title.
#[tokio::test]
async fn the_real_sweep_reaps_a_child_that_renamed_itself_after_spawn() {
    let dir = tempfile::tempdir().unwrap();
    write_executable(
        &dir.path().join("renames.sh"),
        "#!/bin/sh\nsleep 0.3\nexec sleep 30\n",
    );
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
        .start(&launch_cfg("dev", "./renames.sh", &[]))
        .await
        .unwrap();
    let recorded = registry.list().await;
    assert_eq!(recorded.len(), 1);
    let pid = recorded[0].pid;
    let raw_pid = u32::try_from(pid).unwrap();
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(25),
        async || {
            mainframe_runtime::process::inspect::command_line(raw_pid, None)
                .await
                .is_some_and(|command| command == "sleep 30")
        },
    )
    .await
    .expect("the child should exec into its new command line");

    let mut deps = default_sweep_deps();
    deps.grace = Some(Duration::from_millis(500));
    let result = sweep_stray_children(&*registry, &deps).await;
    assert_eq!(result.reaped, 1);

    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(50),
        async || started_of(pid).is_none(),
    )
    .await
    .unwrap();
    assert!(registry.list().await.is_empty());

    // Cleanup: reap the group if anything survived the assertions.
    crate::process::sweep::default_kill(pid, Signal::Kill, true);
}

/// A file registry whose `add` lands only after a delay.
struct SlowAdd {
    file: FileChildRegistry,
    adds: AtomicUsize,
}

impl ChildRegistryPort for SlowAdd {
    fn add(&self, entry: ManagedChildEntry) -> BoxFuture<'_, ()> {
        Box::pin(async move {
            tokio::time::sleep(Duration::from_millis(300)).await;
            self.file.add(entry).await;
            self.adds.fetch_add(1, Ordering::SeqCst);
        })
    }
    fn remove(&self, pid: i64) -> BoxFuture<'_, ()> {
        self.file.remove(pid)
    }
    fn list(&self) -> BoxFuture<'_, Vec<ManagedChildEntry>> {
        self.file.list()
    }
}

#[tokio::test]
async fn a_child_that_exits_before_its_record_lands_leaves_no_record() {
    let dir = tempfile::tempdir().unwrap();
    let registry = Arc::new(SlowAdd {
        file: FileChildRegistry::new(
            dir.path()
                .join("children.json")
                .to_string_lossy()
                .into_owned(),
        ),
        adds: AtomicUsize::new(0),
    });
    let manager = LaunchManager::new(
        "proj-1",
        dir.path().to_string_lossy().into_owned(),
        recorder().0,
        None,
        None,
        Some(registry.clone()),
    );

    manager
        .start(&launch_cfg("dev", "sh", &["-c", "sleep 0.1"]))
        .await
        .unwrap();
    // `start` returns once the record has landed, after the child exited.
    assert_eq!(registry.adds.load(Ordering::SeqCst), 1);
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(25),
        async || registry.list().await.is_empty(),
    )
    .await
    .expect("the exited child's record should be forgotten");
}
