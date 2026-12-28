use super::*;
use mainframe_runtime::process::{Signal, Target, is_alive, is_group_alive, signal};

/// SIGKILLs the group when the test ends, pass or fail.
struct KillGroupOnDrop(u32);

impl Drop for KillGroupOnDrop {
    fn drop(&mut self) {
        let _ = signal(Target::Group(self.0), Signal::Kill); /* expected: the group may be gone */
    }
}

fn quick_stop_manager() -> LaunchManager {
    LaunchManager::with_timings(
        "proj-1",
        "/tmp",
        recorder().0,
        None,
        None,
        None,
        LaunchTimings {
            stop_grace: Duration::from_millis(300),
            ..LaunchTimings::default()
        },
    )
}

/// Starts a shell leader that SIGTERM ends at once, with a member that
/// ignores SIGTERM. Returns the leader's pid and the member's.
async fn start_group_with_stubborn_member(manager: &LaunchManager) -> (u32, u32) {
    let dir = tempfile::tempdir().unwrap();
    let member_file = dir.path().join("member");
    let script = format!(
        "sh -c 'trap \"\" TERM HUP; echo $$ > {}; exec sleep 60' & wait",
        member_file.display()
    );
    manager.start(&cfg("dev", &script, None)).await.unwrap();
    let leader = manager
        .inner
        .processes
        .get("dev")
        .and_then(|entry| entry.pid)
        .expect("spawned pid");
    let mut member = None;
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(10),
        async || {
            member = std::fs::read_to_string(&member_file)
                .ok()
                .and_then(|text| text.trim().parse::<u32>().ok());
            member.is_some()
        },
    )
    .await
    .expect("the member should write its pid once its trap is set");
    (leader, member.unwrap())
}

/// A member that ignores SIGTERM keeps the group, and the port, alive after
/// the leader dies: stop must SIGKILL the group.
#[tokio::test]
async fn stop_kills_a_group_member_that_outlives_the_leader() {
    let manager = quick_stop_manager();
    let (leader, member) = start_group_with_stubborn_member(&manager).await;
    let _group = KillGroupOnDrop(leader);

    manager.stop("dev").await;

    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(10),
        async || !is_alive(member),
    )
    .await
    .expect("the member must die with the stop");
}

/// No stop can reach what a crashed leader leaves running, and it keeps the
/// ports the next run needs.
#[tokio::test]
async fn a_leader_that_crashes_takes_its_group_with_it() {
    let manager = quick_stop_manager();
    let dir = tempfile::tempdir().unwrap();
    let pids = dir.path().join("pids");
    let script = format!("sleep 60 & echo $$ $! > {}; exit 1", pids.display());

    manager.start(&cfg("dev", &script, None)).await.unwrap();
    wait_until(|| manager.get_status("dev") == LaunchProcessStatus::Failed).await;

    let pids = std::fs::read_to_string(&pids).unwrap();
    let (leader, member) = pids.trim().split_once(' ').unwrap();
    let _group = KillGroupOnDrop(leader.parse().unwrap());
    let member: u32 = member.parse().unwrap();
    // Dead, it still counts as alive until launchd or init reaps it.
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(10),
        async || !is_alive(member),
    )
    .await
    .expect("the background server outlived the crash");
}

/// A start issued once the old leader is reaped, while its stubborn member
/// still awaits SIGKILL, must not spawn until the old group is gone.
#[tokio::test]
async fn a_start_during_a_stop_waits_for_the_old_group() {
    let manager = Arc::new(quick_stop_manager());
    let (leader, _member) = start_group_with_stubborn_member(&manager).await;
    let _group = KillGroupOnDrop(leader);

    let stopping = {
        let manager = manager.clone();
        tokio::spawn(async move { manager.stop("dev").await })
    };
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(5),
        async || !manager.inner.processes.contains_key("dev"),
    )
    .await
    .expect("the leader should die on SIGTERM");
    assert!(is_group_alive(leader), "the member still holds the group");

    // Two starts queued behind the stop: one runs, the other sees its run.
    let restart = cfg("dev", "exec sleep 60", None);
    let (first, second) = tokio::time::timeout(Duration::from_secs(20), async {
        tokio::join!(manager.start(&restart), manager.start(&restart))
    })
    .await
    .expect("neither start should wait on the replacement");
    first.unwrap();
    second.unwrap();
    assert!(
        !is_group_alive(leader),
        "started before the old group was gone"
    );
    assert_eq!(manager.get_status("dev"), LaunchProcessStatus::Running);
    let replacement = manager
        .inner
        .processes
        .get("dev")
        .and_then(|entry| entry.pid)
        .expect("the replacement is registered");
    let _replacement = KillGroupOnDrop(replacement);
    stopping.await.unwrap();
    manager.stop_all().await;
}
