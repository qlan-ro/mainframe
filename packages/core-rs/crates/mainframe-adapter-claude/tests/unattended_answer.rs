//! A launched Unattended chat answers Claude's safety checks by itself, and logs it
//! without the command. It runs in its own binary, as `stdout_trace_metadata.rs` does.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::sync::{Arc, Mutex};
use std::time::Duration;

use mainframe_adapter_api::SessionSink;
use mainframe_adapter_claude::session::ClaudeSession;
use mainframe_types::adapter::{ControlRequest, SessionOptions, SessionSpawnOptions};
use mainframe_types::settings::ExecutionMode;
use serde_json::{Value, json};
use tracing::field::{Field, Visit};
use tracing::{Event, Metadata, Subscriber, span};

/// Reports the mode it was started in, asks once, and keeps the first line it is sent.
const CLI: &str = r#"if [ "$1" = --version ]; then cat "$0.version"; exit; fi
while [ "$1" != --permission-mode ]; do shift; done
printf '{"type":"system","subtype":"init","session_id":"s1","permissionMode":"%s"}\n' "$2"
cat "$0.request"
read -r line && printf '%s\n' "$line" > "$0.answer.part" && mv "$0.answer.part" "$0.answer"
read -r line"#;

#[derive(Default)]
struct Asked(Mutex<usize>);

impl SessionSink for Asked {
    mainframe_adapter_api::forward_session_sink!(
        on_init,
        on_message,
        on_tool_result,
        on_result,
        on_exit,
        on_error,
        on_compact,
        on_compact_start,
        on_context_usage,
        on_plan_file,
        on_skill_file,
        on_queued_processed,
        on_todo_update,
        on_pr_detected,
        on_cli_message,
        on_skill_loaded,
        on_subagent_child
    );
    fn on_permission(&self, _request: ControlRequest) {
        *self.0.lock().unwrap() += 1;
    }
    fn on_permission_cancelled(&self, _request_id: &str) {}
}

/// Every event as one line of `field=value` pairs.
#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<String>>>);

struct Line(String);

impl Visit for Line {
    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        self.0.push_str(&format!("{}={value:?} ", field.name()));
    }
}

impl Subscriber for Log {
    fn enabled(&self, _: &Metadata<'_>) -> bool {
        true
    }
    fn new_span(&self, _: &span::Attributes<'_>) -> span::Id {
        span::Id::from_u64(1)
    }
    fn record(&self, _: &span::Id, _: &span::Record<'_>) {}
    fn record_follows_from(&self, _: &span::Id, _: &span::Id) {}
    fn enter(&self, _: &span::Id) {}
    fn exit(&self, _: &span::Id) {}
    fn event(&self, event: &Event<'_>) {
        let mut line = Line(format!("{} ", event.metadata().level()));
        event.record(&mut line);
        self.0.lock().unwrap().push(line.0);
    }
}

/// The answer a process launched in `mode` got without the person, if any.
async fn answered(version: &str, mode: ExecutionMode, plan: bool) -> Option<Value> {
    let dir = tempfile::tempdir().unwrap();
    let path = |name: &str| dir.path().join(name).to_str().unwrap().to_owned();
    std::fs::write(path("claude.version"), version).unwrap();
    let request = json!({
        "type": "control_request", "request_id": "req-1",
        "request": {
            "subtype": "can_use_tool", "tool_name": "Bash", "tool_use_id": "tu-1",
            "agent_id": "agent-1", "input": {"command": "TOKEN=hunter2 rm -rf ~/build"},
            "description": "Uses hunter2", "decision_reason": "hunter2 is not a path",
            "decision_reason_type": "safetyCheck", "decision_reason_code": "wide_removal"
        }
    });
    std::fs::write(path("claude.request"), format!("{request}\n")).unwrap();
    mainframe_runtime::test_support::write_shell_script(&dir.path().join("claude"), CLI).unwrap();
    let session = session_in(dir.path().to_str().unwrap());
    let sink = Arc::new(Asked::default());
    let options = SessionSpawnOptions {
        model: None,
        permission_mode: Some(mode),
        plan_mode: Some(plan),
        executable_path: Some(path("claude")),
        system_prompt: None,
        tuning: None,
        small_fast_model: None,
        default_model: None,
        no_persistence: None,
        orchestration_mcp: None,
    };
    session.spawn(options, Some(sink.clone())).await.unwrap();
    let answer = dir.path().join("claude.answer");
    let asked = || *sink.0.lock().unwrap();
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(5),
        async || asked() > 0 || answer.exists(),
    )
    .await
    .unwrap();
    session.kill().await.unwrap();
    let answer = std::fs::read(answer).ok();
    assert_eq!(asked(), usize::from(answer.is_none()), "{version} {mode:?}");
    answer.map(|line| serde_json::from_slice(&line).unwrap())
}

fn session_in(project_path: &str) -> Arc<ClaudeSession> {
    let session = Arc::new(ClaudeSession::new(
        SessionOptions {
            codex_home: None,
            project_path: project_path.into(),
            chat_id: None,
            mainframe_chat_id: "chat".into(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        Arc::new(mainframe_background_tasks::tracker::BackgroundTaskTracker::new()),
        Arc::new(mainframe_claude_workflows::store::ClaudeWorkflowStore::new()),
        mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"),
    ));
    session.init_weak();
    session
}

#[tokio::test]
async fn a_launched_unattended_chat_allows_a_safety_check_and_logs_no_command() {
    const CHECKED: &str = "2.1.345 (Claude Code)";
    let log = Log::default();
    tracing::subscriber::set_global_default(log.clone()).unwrap();

    let answer = answered(CHECKED, ExecutionMode::Yolo, false).await;
    let answer = &answer.expect("answered without a prompt")["response"]["response"];
    assert_eq!(answer["behavior"], "allow");
    assert_eq!(
        answer["updatedInput"]["command"],
        "TOKEN=hunter2 rm -rf ~/build"
    );

    let lines = log.0.lock().unwrap().clone();
    let logged: Vec<_> = lines
        .iter()
        .filter(|line| line.contains("allowed a safety check in Unattended"))
        .collect();
    assert_eq!(logged.len(), 1, "{logged:?}");
    for part in [
        "INFO",
        "session_id=",
        "Bash",
        "safetyCheck",
        "wide_removal",
        "agent-1",
    ] {
        assert!(logged[0].contains(part), "{part} in {}", logged[0]);
    }
    let leaked: Vec<_> = lines
        .iter()
        .filter(|line| line.contains("hunter2"))
        .collect();
    assert!(leaked.is_empty(), "{leaked:?}");

    for (version, mode, plan) in [
        (CHECKED, ExecutionMode::Yolo, true),
        ("2.1.344 (Claude Code)", ExecutionMode::Yolo, false),
        ("unreadable", ExecutionMode::Yolo, false),
    ] {
        let answer = answered(version, mode, plan).await;
        assert_eq!(answer, None, "{version}, {mode:?}, plan: {plan}");
    }
}
