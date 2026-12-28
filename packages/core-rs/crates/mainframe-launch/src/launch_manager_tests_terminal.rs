use super::*;
use mainframe_runtime::process::is_alive;

fn output(manager: &LaunchManager) -> String {
    let chunks = manager.get_output_buffer("dev").into_iter();
    chunks.map(|entry| entry.data).collect()
}

async fn started(script: &str) -> (LaunchManager, String) {
    let manager = manager(recorder().0);
    manager.start(&cfg("dev", script, None)).await.unwrap();
    wait_until(|| output(&manager).contains("ready")).await;
    let run = manager.terminal_run("dev").await.unwrap();
    (manager, run)
}

async fn type_in(manager: &LaunchManager, run: &str, data: &str, size: Option<(u16, u16)>) {
    manager
        .terminal_input("dev", run, data, size)
        .await
        .unwrap();
}

/// The script never reads its input, so only the terminal can turn ⌃C into a signal.
#[tokio::test]
async fn control_c_stops_the_program_and_its_children() {
    let (manager, run) = started("sleep 60 & echo child=$! ready; exec sleep 60").await;
    let text = output(&manager);
    let child = text.split("child=").nth(1).unwrap();
    let child: u32 = child.split_whitespace().next().unwrap().parse().unwrap();

    type_in(&manager, &run, "\x03", None).await;

    wait_until(|| manager.get_status("dev") == LaunchProcessStatus::Stopped).await;
    wait_until(|| !is_alive(child)).await;
}

/// A daemon started as a script's background job inherits an ignored SIGINT.
#[test]
fn an_ignored_sigint_is_not_handed_on_to_the_program() {
    let status = std::process::Command::new("sh")
        .args(["-c", "trap '' INT; exec \"$0\" control_c_stops_the_program"])
        .arg(std::env::current_exe().unwrap())
        .status()
        .unwrap();
    assert!(status.success());
}

#[tokio::test]
async fn a_crash_long_after_a_handled_control_c_still_counts_as_failed() {
    let manager = LaunchManager::with_timings(
        "proj-1",
        "/tmp",
        recorder().0,
        None,
        None,
        None,
        LaunchTimings {
            stop_grace: Duration::from_millis(50),
            ..LaunchTimings::default()
        },
    );
    let script = "trap 'c=1; echo caught' INT; echo ready; while [ -z \"$c\" ]; do sleep 0.02; done; sleep 0.3; exit 1";
    manager.start(&cfg("dev", script, None)).await.unwrap();
    wait_until(|| output(&manager).contains("ready")).await;
    let run = manager.terminal_run("dev").await.unwrap();
    type_in(&manager, &run, "\x03", None).await;
    wait_until(|| output(&manager).contains("caught")).await;
    wait_until(|| manager.get_status("dev") == LaunchProcessStatus::Failed).await;
}

#[tokio::test]
async fn a_resize_reaches_a_program_that_is_already_drawing() {
    let script = "trap 'stty size; exit 0' WINCH; echo ready; while :; do sleep 0.05; done";
    let (manager, run) = started(script).await;
    type_in(&manager, &run, "", Some((96, 42))).await;
    wait_until(|| output(&manager).contains("42 96")).await;
}

#[tokio::test]
async fn a_program_can_ask_on_the_controlling_terminal() {
    let script = "exec 3<>/dev/tty && echo ready >&3; read answer <&3; echo got=$answer; exit 0";
    let (manager, run) = started(script).await;
    type_in(&manager, &run, "secret\r", None).await;
    wait_until(|| output(&manager).contains("got=secret")).await;
}

#[test]
fn a_terminal_macos_asks_to_open_again_is_opened_again() {
    let mut answers = vec![Ok(7), Err(-6), Err(-6)];
    let opened = super::super::pty::opened(|| {
        let answer = answers.pop().unwrap();
        answer.map_err(std::io::Error::from_raw_os_error)
    });
    assert_eq!(opened.unwrap(), 7);
}
