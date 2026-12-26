use super::*;

use std::sync::Mutex;

use mainframe_runtime::test_support::poll_until;
use mainframe_types::sync::LockExt as _;
use tokio::sync::Notify;

fn collecting() -> (OutputSink, Arc<Mutex<Vec<String>>>) {
    let lines = Arc::new(Mutex::new(Vec::new()));
    let sink_lines = lines.clone();
    let sink: OutputSink = Arc::new(move |line| sink_lines.lock_recover().push(line));
    (sink, lines)
}

#[tokio::test]
async fn streams_both_streams_stripped_and_reports_the_exit_code() {
    let (sink, lines) = collecting();
    let outcome = run_update(
        CommandSpec {
            program: "sh".into(),
            args: vec![
                "-c".into(),
                "printf '\\033[32m==> Upgrading\\033[0m\\n'; echo oops >&2; exit 3".into(),
            ],
        },
        &ResolvedPath::from_value("/usr/bin:/bin"),
        sink,
    )
    .await;
    assert_eq!(outcome, RunOutcome::Exited(Some(3)));
    let mut got = lines.lock_recover().clone();
    got.sort();
    assert_eq!(got, ["==> Upgrading", "oops"]);
}

#[tokio::test]
async fn a_missing_program_is_a_spawn_failure() {
    let (sink, _) = collecting();
    let outcome = run_update(
        CommandSpec {
            program: "/nonexistent/brew".into(),
            args: vec![],
        },
        &ResolvedPath::from_value("/usr/bin:/bin"),
        sink,
    )
    .await;
    assert!(matches!(outcome, RunOutcome::SpawnFailed(_)));
}

/// A shell that waits on a child of its own, as a CLI's sign-in helper would.
fn waiting_shell() -> CommandSpec {
    CommandSpec {
        program: "sh".into(),
        args: vec!["-c".into(), "sleep 300 & echo $!; wait".into()],
    }
}

async fn ended_with_its_child(limits: RunLimits, cancelled: bool) -> RunOutcome {
    let (collect, lines) = collecting();
    let started = Arc::new(Notify::new());
    let notify = started.clone();
    let sink: OutputSink = Arc::new(move |line| {
        collect(line);
        if cancelled {
            notify.notify_one();
        }
    });
    let path = ResolvedPath::from_value("/usr/bin:/bin");
    let outcome = run_streamed(waiting_shell(), &path, limits, sink, started.notified()).await;
    let child: u32 = lines.lock_recover()[0].parse().unwrap();
    let gone = async || !mainframe_runtime::process::is_alive(child);
    poll_until(Duration::from_secs(20), Duration::from_millis(10), gone)
        .await
        .expect("the child ends with the command");
    outcome
}

#[tokio::test]
async fn stopping_a_command_ends_what_it_started() {
    let limits = |timeout| RunLimits {
        timeout,
        hold_stdin: false,
    };
    let cancelled = ended_with_its_child(limits(Duration::from_secs(60)), true).await;
    assert_eq!(cancelled, RunOutcome::Cancelled);
    let late = ended_with_its_child(limits(Duration::from_secs(5)), false).await;
    assert_eq!(late, RunOutcome::TimedOut);
}

#[tokio::test]
async fn a_held_input_never_ends() {
    let (sink, _) = collecting();
    let limits = RunLimits {
        timeout: Duration::from_millis(500),
        hold_stdin: true,
    };
    let command = CommandSpec {
        program: "cat".into(),
        args: vec![],
    };
    let path = ResolvedPath::from_value("/usr/bin:/bin");
    let outcome = run_streamed(command, &path, limits, sink, std::future::pending()).await;
    assert_eq!(outcome, RunOutcome::TimedOut);
}

#[test]
fn permission_heuristic() {
    assert!(looks_like_permission_failure(
        "Error: EACCES: permission denied, mkdir"
    ));
    assert!(looks_like_permission_failure(
        "sudo: a terminal is required to read the password"
    ));
    assert!(looks_like_permission_failure(
        "/usr/local/Cellar is not writable."
    ));
    assert!(!looks_like_permission_failure("npm error 404 Not Found"));
}
