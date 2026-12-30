//! What an Unattended chat logs about Claude's safety checks: never the command.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

mod log_capture;

use mainframe_adapter_api::test_support::NullSink;
use mainframe_adapter_claude::events::handle_stdout;
use mainframe_types::adapter::SessionSpawnOptions;
use mainframe_types::settings::ExecutionMode;
use serde_json::json;

const CLI: &str = "[ \"$1\" = --version ] && exec cat \"$0.version\"\nexec sleep 30";

/// Launches `version` in Unattended and has it raise one safety check.
async fn raise_safety_check(version: &str, command: &str) {
    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("claude");
    std::fs::write(dir.path().join("claude.version"), version).unwrap();
    mainframe_runtime::test_support::write_shell_script(&cli, CLI).unwrap();
    let session = log_capture::session_in(dir.path().to_str().unwrap());
    let options = SessionSpawnOptions {
        model: None,
        permission_mode: Some(ExecutionMode::Yolo),
        plan_mode: None,
        executable_path: Some(cli.to_str().unwrap().into()),
        system_prompt: None,
        tuning: None,
        small_fast_model: None,
        default_model: None,
        no_persistence: None,
        orchestration_mcp: None,
        read_only: false,
    };
    session.spawn(options, None).await.unwrap();
    let init = json!({
        "type": "system", "subtype": "init", "permissionMode": "bypassPermissions",
        "claude_code_version": version
    });
    let request = json!({
        "type": "control_request", "request_id": "req-1",
        "request": {
            "subtype": "can_use_tool", "tool_name": "Bash", "tool_use_id": "tu-1",
            "agent_id": "agent-1", "input": {"command": command},
            "description": "Uses hunter2", "decision_reason": "hunter2 is not a path",
            "decision_reason_type": "safetyCheck", "decision_reason_code": "wide_removal"
        }
    });
    handle_stdout(
        &session,
        format!("{init}\n{request}\n").as_bytes(),
        &NullSink,
    );
    session.kill().await.unwrap();
}

#[tokio::test]
async fn an_answered_safety_check_is_logged_without_the_command() {
    let fields = log_capture::install();
    let logged = |message: &str| {
        let events = fields.lock().unwrap();
        let mut found = events.clone();
        found.retain(|event| {
            log_capture::value(event, "message").is_some_and(|text| text.starts_with(message))
        });
        found
    };

    let answered = "answered a safety check";
    raise_safety_check("2.1.345", "rm /tmp/mf/hunter2").await;
    raise_safety_check("2.1.345", "rm -rf ~/hunter2").await;
    let answers = logged(answered);
    let behaviors = answers
        .iter()
        .map(|answer| log_capture::value(answer, "behavior"));
    let expected = [Some("Allow"), Some("Deny")];
    assert_eq!(behaviors.collect::<Vec<_>>(), expected);
    for (name, value) in [
        ("tool_name", "Bash"),
        ("reason_type", "\"safetyCheck\""),
        ("reason_code", "\"wide_removal\""),
        ("agent_id", "\"agent-1\""),
    ] {
        assert_eq!(log_capture::value(&answers[0], name), Some(value));
    }
    assert!(log_capture::value(&answers[0], "session_id").is_some());
    assert_eq!(logged("Claude's safety checks still ask").len(), 0);

    raise_safety_check("2.1.344", "echo hunter2").await;
    assert_eq!(logged(answered).len(), 2);
    assert_eq!(logged("Claude's safety checks still ask").len(), 1);

    let events = fields.lock().unwrap();
    let mut values = events.iter().flatten().map(|(_, value)| value);
    let leaked = values.find(|value| value.contains("hunter2"));
    assert_eq!(leaked, None);
}
