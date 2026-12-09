use super::*;

#[tokio::test]
async fn reaps_a_tunnel_by_pid_when_its_command_matches() {
    let registry = FakeRegistry::new(vec![tunnel(4242)]);
    let (kill, calls) = recording_kill(true);
    let result = sweep_stray_children(
        &*registry,
        &deps(
            dies_on_sigterm(HashMap::from([(
                4242,
                Some(format!("{BIN} tunnel --url http://localhost:4173")),
            )])),
            constant_cwd(None),
            kill,
        ),
    )
    .await;
    assert_eq!(*calls.lock().unwrap(), vec![(4242, Signal::Term, false)]);
    assert_eq!(
        result,
        SweepResult {
            total: 1,
            reaped: 1,
            skipped: 0
        }
    );
    assert_eq!(registry.remaining(), Vec::<i64>::new());
}

#[tokio::test]
async fn never_kills_a_launch_pid_reused_by_a_bystander_but_prunes_it() {
    let registry = FakeRegistry::new(vec![launch(5000)]);
    let (kill, calls) = recording_kill(true);
    let result = sweep_stray_children(
        &*registry,
        &deps(
            constant_command("/usr/bin/postgres -D /data"),
            constant_cwd(Some("/var/lib/postgres")),
            kill,
        ),
    )
    .await;
    assert!(calls.lock().unwrap().is_empty());
    assert_eq!(
        result,
        SweepResult {
            total: 1,
            reaped: 0,
            skipped: 1
        }
    );
    assert_eq!(registry.remaining(), Vec::<i64>::new());
}

#[tokio::test]
async fn never_kills_a_launch_group_whose_cwd_no_longer_matches() {
    let registry = FakeRegistry::new(vec![launch(5000)]);
    let (kill, calls) = recording_kill(true);
    sweep_stray_children(
        &*registry,
        &deps(
            constant_command("/opt/homebrew/bin/pnpm run dev"),
            constant_cwd(Some("/Users/me/other")),
            kill,
        ),
    )
    .await;
    assert!(calls.lock().unwrap().is_empty());
    assert_eq!(registry.remaining(), Vec::<i64>::new());
}

#[tokio::test]
async fn prunes_the_stale_record_of_a_pid_no_longer_alive() {
    let registry = FakeRegistry::new(vec![launch(5000)]);
    let (kill, calls) = recording_kill(true);
    let result =
        sweep_stray_children(&*registry, &deps(none_command(), constant_cwd(None), kill)).await;
    assert!(calls.lock().unwrap().is_empty());
    assert_eq!(
        result,
        SweepResult {
            total: 1,
            reaped: 0,
            skipped: 1
        }
    );
    assert_eq!(registry.remaining(), Vec::<i64>::new());
}

#[tokio::test]
async fn leaves_the_registry_intact_and_reaps_nothing_on_win32() {
    let registry = FakeRegistry::new(vec![tunnel(1), launch(2)]);
    let calls = Arc::new(AtomicUsize::new(0));
    let seen = calls.clone();
    let process_command: ProcessQueryFn = Arc::new(move |_pid| {
        seen.fetch_add(1, Ordering::SeqCst);
        Box::pin(async { Some(format!("{BIN} tunnel run")) })
    });
    let (kill, kill_calls) = recording_kill(true);
    let result = sweep_stray_children(
        &*registry,
        &SweepDeps {
            process_command,
            process_cwd: constant_cwd(None),
            kill,
            platform: Some(SweepPlatform::Win32),
            grace: None,
        },
    )
    .await;
    assert!(kill_calls.lock().unwrap().is_empty());
    assert_eq!(calls.load(Ordering::SeqCst), 0);
    assert_eq!(registry.remaining(), vec![1, 2]);
    assert_eq!(
        result,
        SweepResult {
            total: 2,
            reaped: 0,
            skipped: 2
        }
    );
}

#[tokio::test]
async fn retains_the_record_of_a_still_alive_orphan_whose_kill_fails() {
    let registry = FakeRegistry::new(vec![launch(5000)]);
    let (kill, calls) = recording_kill(false);
    let result = sweep_stray_children(
        &*registry,
        &deps(
            constant_command("/opt/homebrew/bin/pnpm run dev"),
            constant_cwd(Some(CWD)),
            kill,
        ),
    )
    .await;
    assert_eq!(*calls.lock().unwrap(), vec![(5000, Signal::Term, true)]);
    assert_eq!(
        result,
        SweepResult {
            total: 1,
            reaped: 0,
            skipped: 1
        }
    );
    assert_eq!(registry.remaining(), vec![5000]);
}

#[tokio::test]
async fn treats_a_failing_kill_as_a_failure_and_retains_the_record() {
    let registry = FakeRegistry::new(vec![launch(1), launch(2)]);
    let kill: KillFn = Arc::new(|pid, _sig, _group| pid != 1);
    let result = sweep_stray_children(
        &*registry,
        &deps(
            dies_on_sigterm(HashMap::from([
                (1, Some(format!("{PNPM} run dev"))),
                (2, Some(format!("{PNPM} run dev"))),
            ])),
            constant_cwd(Some(CWD)),
            kill,
        ),
    )
    .await;
    assert_eq!(
        result,
        SweepResult {
            total: 2,
            reaped: 1,
            skipped: 1
        }
    );
    assert_eq!(registry.remaining(), vec![1]);
}
