use super::*;
use crate::identity::{ProcessIdentity, ProcessInfo};

async fn signals_after_term(next_start: Option<&'static str>) -> Vec<(u32, Signal)> {
    let tracker = BackgroundTaskTracker::new();
    let started = Arc::new(Mutex::new(Some("original")));
    let observed = started.clone();
    *tracker.process.inspect.lock_recover() = Arc::new(move |pid| {
        let started = *observed.lock_recover();
        Box::pin(async move {
            Some(ProcessInfo {
                identity: ProcessIdentity {
                    pid,
                    started: started?.to_owned(),
                },
                parent: 1,
                group: 1,
            })
        })
    });

    let log = Arc::new(Mutex::new(Vec::new()));
    let calls = log.clone();
    set_tree_kill_for_tests(
        &tracker.process,
        Arc::new(move |pid, signal| {
            calls.lock_recover().push((pid, signal));
            if signal == Signal::Sigterm {
                *started.lock_recover() = next_start;
            }
            Box::pin(async { Ok(()) })
        }),
    );
    let identity = tracker.process.inspect(42).await.unwrap().identity;
    assert!(sigterm_then_kill(&tracker.process, &identity).await.ok);
    tk_calls(&log)
}

#[tokio::test(start_paused = true)]
async fn reused_pid_is_not_killed() {
    assert_eq!(
        signals_after_term(Some("replacement")).await,
        [(42, Signal::Sigterm)]
    );
}

#[tokio::test(start_paused = true)]
async fn exited_process_is_not_killed() {
    assert_eq!(signals_after_term(None).await, [(42, Signal::Sigterm)]);
}

#[tokio::test(start_paused = true)]
async fn same_process_is_killed() {
    assert_eq!(
        signals_after_term(Some("original")).await,
        [(42, Signal::Sigterm), (42, Signal::Sigkill)]
    );
}
