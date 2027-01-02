use super::*;
use mainframe_runtime::process::is_alive;
use std::process::Stdio;

#[test]
fn invalid_targets_are_rejected() {
    assert!(!default_kill(-1, Signal::Term, false));
    assert!(!default_kill(i64::from(u32::MAX) + 1, Signal::Term, true));
}

/// Starts a group whose leader runs `script`, which writes a member's pid to `$PID_FILE`.
async fn start_group(script: &str) -> (tokio::process::Child, u32) {
    start_group_in(tempfile::tempdir().unwrap().path(), script).await
}

async fn start_group_in(dir: &std::path::Path, script: &str) -> (tokio::process::Child, u32) {
    let pid_file = dir.join("member");
    let leader = tokio::process::Command::new("/bin/sh")
        .args(["-c", script])
        .env("PID_FILE", &pid_file)
        .current_dir(dir)
        .stdin(Stdio::null())
        .process_group(0)
        .spawn()
        .unwrap();
    let mut member = None;
    poll(async || {
        member = tokio::fs::read_to_string(&pid_file)
            .await
            .ok()
            .and_then(|text| text.trim().parse::<u32>().ok());
        member.is_some()
    })
    .await;
    let member = member.unwrap();
    assert!(is_alive(member));
    (leader, member)
}

async fn poll(done: impl AsyncFnMut() -> bool) {
    let (limit, pause) = (Duration::from_secs(20), Duration::from_millis(5));
    mainframe_runtime::test_support::poll_until(limit, pause, done)
        .await
        .unwrap();
}

/// A launch child is reaped as a GROUP: the leader's `kill(-pgid)` must take a
/// non-leader member (the detached `pnpm`/`tsx` tree) with it.
#[tokio::test]
async fn group_kill_takes_a_non_leader_group_member() {
    let (mut leader, member) =
        start_group("sleep 60 & echo $! > \"$PID_FILE\"; exec sleep 60").await;

    assert!(default_kill(
        i64::from(leader.id().unwrap()),
        Signal::Kill,
        true
    ));

    leader.wait().await.unwrap();
    poll(async || !is_alive(member)).await;
}

#[tokio::test]
async fn a_server_whose_first_process_ended_is_reaped_but_no_group_that_may_be_anothers() {
    let (folder, elsewhere) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let script = "sleep 60 & echo $! > \"$PID_FILE\"";
    let (mut leader, member) = start_group_in(folder.path(), script).await;
    let mut entry = launch(i64::from(leader.id().unwrap()));
    leader.wait().await.unwrap();
    let deps = SweepDeps {
        grace: Some(Duration::ZERO),
        ..default_sweep_deps()
    };

    let path = |dir: &tempfile::TempDir| Some(dir.path().to_string_lossy().into_owned());
    for (case, spawned_at, runs_in) in [
        ("before the computer started", 0, path(&folder)),
        ("a group elsewhere has its id", now_ms(), path(&elsewhere)),
        ("recorded without a folder", now_ms(), None),
    ] {
        (entry.spawned_at, entry.folder) = (spawned_at, runs_in);
        assert!(
            matches!(reap_entry(&deps, &entry).await, Reap::Prune),
            "{case}"
        );
        assert!(is_alive(member), "{case}");
    }

    entry.folder = path(&folder);
    assert!(matches!(reap_entry(&deps, &entry).await, Reap::Reaped));
    poll(async || !is_alive(member)).await;
}
