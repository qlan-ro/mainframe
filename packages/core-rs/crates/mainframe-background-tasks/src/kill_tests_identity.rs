use super::*;
use crate::identity::{InspectionError, ProcessIdentity, ProcessInfo};

async fn signals_after_term(
    next_start: Result<Option<&'static str>, InspectionError>,
) -> (StopResult, Vec<(u32, Signal)>) {
    let tracker = BackgroundTaskTracker::new();
    let started = Arc::new(Mutex::new(Ok(Some("original|coarse"))));
    let observed = started.clone();
    *tracker.process.inspect.lock_recover() = Arc::new(move |pid| {
        let started = *observed.lock_recover();
        Box::pin(async move {
            Ok(started?.map(|started| ProcessInfo {
                identity: ProcessIdentity {
                    pid,
                    started: started.to_owned(),
                },
                parent: 1,
            }))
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
    let identity = tracker.process.inspect(42).await.unwrap().unwrap().identity;
    let result = super::os::sigterm_then_kill(&tracker.process, &identity).await;
    (result, tk_calls(&log))
}

#[tokio::test(start_paused = true)]
async fn reused_pid_is_not_killed() {
    assert_eq!(
        successful_signals_after_term(Some("replacement|coarse")).await,
        [(42, Signal::Sigterm)]
    );
}

#[tokio::test(start_paused = true)]
async fn exited_process_is_not_killed() {
    assert_eq!(
        successful_signals_after_term(None).await,
        [(42, Signal::Sigterm)]
    );
}

#[tokio::test(start_paused = true)]
async fn same_process_is_killed() {
    assert_eq!(
        successful_signals_after_term(Some("original|coarse")).await,
        [(42, Signal::Sigterm), (42, Signal::Sigkill)]
    );
}

async fn successful_signals_after_term(started: Option<&'static str>) -> Vec<(u32, Signal)> {
    let (result, signals) = signals_after_term(Ok(started)).await;
    assert!(result.ok);
    signals
}

#[tokio::test(start_paused = true)]
async fn inspection_failure_after_term_is_unverified() {
    let (result, signals) = signals_after_term(Err(InspectionError)).await;
    assert!(!result.ok);
    assert!(result.error.unwrap().contains("could not be verified"));
    assert_eq!(signals, [(42, Signal::Sigterm)]);
}

#[tokio::test]
async fn reused_descendant_is_skipped_before_signalling() {
    let process = crate::process::ProcessDeps::default();
    let mut child = tokio::process::Command::new("/bin/sleep")
        .arg("60")
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let pid = child.id().unwrap();
    let identity = ProcessIdentity {
        pid,
        started: "replacement|".into(),
    };
    assert!(
        !super::os::send::verified(&process, &identity, Signal::Sigkill)
            .await
            .unwrap()
    );
    assert!(child.try_wait().unwrap().is_none());
    child.kill().await.unwrap();
}

#[tokio::test(start_paused = true)]
async fn coarse_read_after_term_is_unverified() {
    let (result, signals) = signals_after_term(Ok(Some("coarse"))).await;
    assert!(!result.ok);
    assert!(result.error.unwrap().contains("could not be verified"));
    assert_eq!(signals, [(42, Signal::Sigterm)]);
}
