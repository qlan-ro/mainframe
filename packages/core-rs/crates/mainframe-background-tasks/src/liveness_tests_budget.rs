use super::*;

#[tokio::test]
async fn sweep_bounds_probes_and_rotates() {
    let (tracker, calls, _) = observable_tracker();
    set_lsof_for_tests(
        &tracker.process,
        Arc::new({
            let calls = calls.clone();
            move |_| {
                calls.fetch_add(1, Ordering::SeqCst);
                Box::pin(async { Ok("p555\naw\nn/p\n".to_string()) })
            }
        }),
    );
    for id in ["t2", "t3", "t4"] {
        seed_running(&tracker, "c1", id, "/p/test.out");
    }
    let now = now_ms() + 20_000;
    let mut suspects = Probes::new();
    run_liveness_sweep(&tracker, &mut suspects, now, false).await;
    assert_eq!(calls.load(Ordering::SeqCst), 2);
    run_liveness_sweep(&tracker, &mut suspects, now + 5_000, false).await;
    assert_eq!(calls.load(Ordering::SeqCst), 4);
    for id in ["t1", "t2", "t3", "t4"] {
        assert_eq!(tracker.get_pid("c1", id), Some(555));
    }
}

#[tokio::test(start_paused = true)]
async fn overrun_waits_a_full_period_before_next_sweep() {
    let (tracker, calls, _) = observable_tracker();
    let mut task = tracker.get("c1", "t1").unwrap();
    task.started_at = now_ms() - 20_000;
    tracker.adopt("c1", task);
    let period = Duration::from_secs(5);
    let started = Arc::new(tokio::sync::Notify::new());
    let release = Arc::new(tokio::sync::Notify::new());
    let completed = Arc::new(tokio::sync::Notify::new());
    set_lsof_for_tests(
        &tracker.process,
        Arc::new({
            let calls = calls.clone();
            let completed = completed.clone();
            let started = started.clone();
            let release = release.clone();
            move |_| {
                calls.fetch_add(1, Ordering::SeqCst);
                let completed = completed.clone();
                started.notify_one();
                let release = release.clone();
                Box::pin(async move {
                    release.notified().await;
                    completed.notify_one();
                    Ok("p555\naw\nn/p\n".to_string())
                })
            }
        }),
    );
    let _scheduler = start_liveness_scheduler_every(tracker, period);
    started.notified().await;
    tokio::time::advance(Duration::from_secs(16)).await;
    release.notify_one();
    completed.notified().await;
    tokio::time::advance(Duration::from_secs(4)).await;
    tokio::task::yield_now().await;
    assert_eq!(calls.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn retained_terminal_tasks_do_no_sweep_work() {
    let (tracker, calls, _) = observable_tracker();
    tracker.end_all_running("c1");
    assert_eq!(tracker.list("c1").len(), 1);
    assert!(tracker.running_bash().is_empty());
    run_liveness_sweep(&tracker, &mut Probes::new(), now_ms(), false).await;
    assert_eq!(calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn older_tasks_back_off_between_probes() {
    let (tracker, calls, _) = observable_tracker();
    let mut probes = Probes::new();
    let now = now_ms();
    run_liveness_sweep(&tracker, &mut probes, now, false).await;
    run_liveness_sweep(&tracker, &mut probes, now + 5_000, false).await;
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    run_liveness_sweep(&tracker, &mut probes, now + 30_000, false).await;
    assert_eq!(calls.load(Ordering::SeqCst), 2);
}
