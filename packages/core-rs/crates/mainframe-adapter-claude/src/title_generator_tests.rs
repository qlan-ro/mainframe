use std::os::unix::process::ExitStatusExt;
use std::process::{ExitStatus, Output};

use super::title_generator::interpret_output;

fn exited(code: i32, stdout: &str, stderr: &str) -> Output {
    Output {
        status: ExitStatus::from_raw(code << 8),
        stdout: stdout.as_bytes().to_vec(),
        stderr: stderr.as_bytes().to_vec(),
    }
}

#[test]
fn a_failed_title_call_reports_stdout_when_stderr_is_empty() {
    let err = interpret_output(
        exited(1, "Not logged in · Please run /login\n", ""),
        "claude",
    )
    .expect_err("exit 1 is an error");
    assert_eq!(
        err.to_string(),
        "claude title generation exited with 1: stdout: Not logged in · Please run /login"
    );
}

#[test]
fn a_failed_title_call_prefers_stderr() {
    let err =
        interpret_output(exited(2, "ignored", "boom"), "claude").expect_err("exit 2 is an error");
    assert_eq!(
        err.to_string(),
        "claude title generation exited with 2: boom"
    );
}

#[test]
fn failed_title_keeps_the_stdout_reason_alongside_cli_notices() {
    for notice in [
        "Warning: this sign-in ends between Monday and Tuesday.",
        "Warning: this sign-in ends soon.\nRun the CLI to refresh it.",
        "Two Claude Code config files exist: this run uses /h/.claude/.config.json, not /h/.claude.json.",
        "Managed settings notices:\n  policyHelper (policyHelper): using static settings",
        "⚠ claude.ai connectors are disabled because another auth source is set",
    ] {
        let reason = format!("Usage limit reached{}", "x".repeat(1100));
        let err = interpret_output(exited(1, &reason, notice), "claude").unwrap_err();
        let detail = err.to_string();
        assert!(detail.contains("Usage limit reached"), "{detail}");
        assert!(detail.contains(notice), "{detail}");
        assert!(
            detail.ends_with('…') && !detail.contains(&reason),
            "{notice}"
        );
    }
}

#[test]
fn a_failed_title_call_with_no_output_says_so() {
    let err = interpret_output(exited(1, "", ""), "claude").expect_err("exit 1 is an error");
    assert_eq!(
        err.to_string(),
        "claude title generation exited with 1: <no stderr or stdout>"
    );
}

#[test]
fn a_successful_title_call_returns_the_finalized_title() {
    let title =
        interpret_output(exited(0, "Fix Login Bug\n", ""), "claude").expect("exit 0 succeeds");
    assert_eq!(title.as_deref(), Some("Fix Login Bug"));
}

#[tokio::test(start_paused = true)]
async fn one_shots_allow_plugin_setup_to_finish_after_printing() {
    let dir = tempfile::tempdir().unwrap();
    let stub = dir.path().join("claude");
    mainframe_runtime::test_support::write_shell_script(
        &stub,
        r#"
        echo 'Plugin Setup'
        echo ready >> "$0.ready"
        while [ ! -f "$0.done" ]; do sleep 0.01; done
    "#,
    )
    .unwrap();
    let binary = stub.to_str().unwrap();
    let path = "/usr/bin:/bin";
    let release = async {
        let ready = stub.with_extension("ready");
        let start = std::time::Instant::now();
        while std::fs::read_to_string(&ready)
            .unwrap_or_default()
            .lines()
            .count()
            < 2
        {
            assert!(
                start.elapsed().as_secs() < 5,
                "waiting for both one-shots to print"
            );
            tokio::task::yield_now().await;
        }
        tokio::time::advance(std::time::Duration::from_secs(31)).await;
        tokio::task::yield_now().await;
        tokio::time::resume();
        std::fs::write(stub.with_extension("done"), "").unwrap();
    };
    let (title, usage, ()) = tokio::join!(
        super::title_generator::generate_claude_title("sample", binary, path),
        super::quota_pull::spawn_claude_usage(binary, path),
        release,
    );
    assert_eq!(title.unwrap().as_deref(), Some("Plugin Setup"));
    assert_eq!(usage.unwrap(), "Plugin Setup\n");
}
