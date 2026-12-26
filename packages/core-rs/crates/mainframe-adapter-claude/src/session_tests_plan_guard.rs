//! Plan mode keeps the approvals of a chat that asks: what a process gets at launch,
//! and what a live one gets when its mode changes.

use super::*;
use crate::cli_capabilities::CliCapabilities;
use crate::session::plan_guard::LaunchBypass;
use ExecutionMode::{AcceptEdits, Auto, Default as Interactive, Yolo};
use mainframe_types::adapter::ControlDestination::Session;
use mainframe_types::adapter::ControlUpdate::SetMode;

const GUARD: &str = "plans ask";
const LIFT: &str = "plans follow settings";

/// A stdin line in short: a guard, a mode, or the line's kind.
fn short(line: &[u8]) -> String {
    let line: Value = serde_json::from_slice(line).unwrap();
    let request = &line["request"];
    let guard = request["settings"].get("useAutoModeDuringPlan");
    match (guard, request["mode"].as_str()) {
        (Some(Value::Bool(false)), _) => GUARD.into(),
        (Some(Value::Null), _) => LIFT.into(),
        (_, Some(mode)) => mode.into(),
        _ if request["settings"].is_object() => "tuning".into(),
        _ => line["type"].as_str().unwrap().into(),
    }
}

fn written(rx: &mut mpsc::Receiver<Vec<u8>>) -> Vec<String> {
    std::iter::from_fn(|| rx.try_recv().ok())
        .map(|line| short(&line))
        .collect()
}

/// A live session launched in Unattended, so nothing guards it.
fn unattended(bypass: LaunchBypass) -> (Arc<ClaudeSession>, mpsc::Receiver<Vec<u8>>) {
    let s = session();
    let rx = spawned_with_stdin(&s);
    s.reset_plan_guard(bypass);
    *s.base_permission_mode.lock_recover() = "bypassPermissions".into();
    (s, rx)
}

fn base(s: &ClaudeSession) -> String {
    s.base_permission_mode.lock_recover().clone()
}

/// The arguments of a process a session launched, and all it was sent up to one prompt.
#[cfg(unix)]
async fn launch(version: &str, mut options: SessionSpawnOptions) -> (Vec<String>, Vec<String>) {
    let dir = tempfile::tempdir().unwrap();
    let path = |name: &str| dir.path().join(name).to_str().unwrap().to_owned();
    std::fs::write(path("claude.version"), version).unwrap();
    let script = r#"if [ "$1" = --version ]; then cat "$0.version"; exit; fi
printf '%s\0' "$@" > "$0.argv"
while read -r line; do
    printf '%s\n' "$line" >> "$0.stdin"
    case "$line" in *'"type":"user"'*) exit;; esac
done"#;
    mainframe_runtime::test_support::write_shell_script(&dir.path().join("claude"), script)
        .unwrap();
    let s = session_in(dir.path().to_str().unwrap());
    options.executable_path = Some(path("claude"));
    s.spawn(options, None).await.unwrap();
    s.send_message("go".into(), vec![], None).await.unwrap();
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(5),
        async || !s.is_spawned(),
    )
    .await
    .unwrap();
    let argv = std::fs::read_to_string(path("claude.argv")).unwrap();
    let stdin = std::fs::read(path("claude.stdin")).unwrap();
    let lines = stdin.split(|b| *b == b'\n').filter(|line| !line.is_empty());
    (
        argv.split_terminator('\0').map(str::to_owned).collect(),
        lines.map(short).collect(),
    )
}

#[cfg(unix)]
#[tokio::test]
async fn a_process_is_guarded_and_offered_bypass_by_its_own_mode_and_version() {
    const NEW: &str = "2.1.300 (Claude Code)";
    const OLD: &str = "2.1.299 (Claude Code)";
    for (version, mode, plan, guarded, bypass) in [
        (NEW, None, false, true, true),
        (NEW, Some(Interactive), true, true, true),
        (NEW, Some(AcceptEdits), false, true, true),
        (NEW, Some(Auto), true, false, true),
        (NEW, Some(Yolo), true, false, true),
        (OLD, Some(Interactive), true, true, false),
        (OLD, Some(AcceptEdits), false, true, false),
        (OLD, Some(Auto), false, false, false),
        (OLD, Some(Yolo), true, false, true),
        ("unreadable", Some(Interactive), false, true, false),
        ("unreadable", Some(Yolo), false, false, true),
    ] {
        for tuned in [false, true] {
            let case = format!("{version}, {mode:?}, plan: {plan}, tuned: {tuned}");
            let mut options = spawn_opts(mode);
            options.plan_mode = Some(plan);
            options.tuning = tuned.then_some(ResolvedTuning {
                effort: None,
                fast: false,
                ultracode: false,
                adaptive_thinking: false,
            });
            let (args, sent) = launch(version, options).await;
            let offered = args
                .iter()
                .any(|arg| arg == "--allow-dangerously-skip-permissions");
            assert_eq!(offered, bypass, "{case}");
            let mut expected = Vec::new();
            expected.extend(guarded.then_some(GUARD));
            expected.extend(tuned.then_some("tuning"));
            expected.push("user");
            assert_eq!(sent, expected, "{case}");
        }
    }
}

#[test]
fn a_process_that_cannot_be_guarded_does_not_start() {
    let s = session();
    let (closed, _) = StdinTx::channel(1);
    s.set_stdin_for_test(Some(closed));
    assert!(matches!(
        s.guard_new_process(),
        Err(AdapterError::NotSpawned(_))
    ));
    assert!(s.stdin_clone().is_none());
}

#[tokio::test]
async fn a_live_mode_change_guards_before_it_tightens_and_lifts_after_it_loosens() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    for (mode, sent) in [
        (AcceptEdits, vec!["acceptEdits"]),
        (Yolo, vec!["bypassPermissions", LIFT]),
        (Interactive, vec![GUARD, "default"]),
        (Yolo, vec!["bypassPermissions", LIFT]),
        (AcceptEdits, vec![GUARD, "acceptEdits"]),
    ] {
        s.set_permission_mode(mode).await.unwrap();
        assert_eq!(written(&mut rx), sent, "{mode:?}");
    }
}

#[tokio::test]
async fn a_mode_change_the_cli_never_got_is_not_kept() {
    let (s, _rx) = unattended(LaunchBypass::Harmless);
    let full = |room: usize| {
        let (tx, rx) = StdinTx::channel(2);
        (0..2 - room).for_each(|_| tx.try_write(b"backlog".to_vec()).unwrap());
        s.set_stdin_for_test(Some(tx));
        rx
    };
    for (room, mode) in [0, 1]
        .map(|room| (room, Interactive))
        .into_iter()
        .chain([0, 1, 2].map(|room| (room, Auto)))
    {
        s.reset_plan_guard(LaunchBypass::Harmless);
        let _held = full(room);
        let result = s.set_permission_mode(mode).await;
        assert!(
            matches!(result, Err(AdapterError::StdinFull(_))),
            "{mode:?}, room for {room}: {result:?}"
        );
        assert_eq!(base(&s), "bypassPermissions", "{mode:?}, room for {room}");
    }
}

/// Switches to Auto and returns all that was sent. `None` never answers the request.
async fn switch_to_auto(
    s: &Arc<ClaudeSession>,
    rx: &mut mpsc::Receiver<Vec<u8>>,
    answer: Option<&str>,
) -> Vec<String> {
    let session = s.clone();
    let switch = tokio::spawn(async move { session.set_permission_mode(Auto).await });
    let mut sent = Vec::new();
    let mut last = Vec::new();
    while sent.last().is_none_or(|line| line != "auto") {
        let line = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await;
        last = line.unwrap().unwrap();
        sent.push(short(&last));
    }
    if sent.contains(&"default".into()) {
        let sink = s.permission_report.lock_recover().sink.clone();
        let sink = sink.and_then(|sink| sink.upgrade());
        report(s, "init", "default", sink.as_deref().unwrap_or(&NullSink));
    }
    assert!(written(rx).is_empty(), "nothing changes before the answer");
    let request: Value = serde_json::from_slice(&last).unwrap();
    let id = request["request_id"].as_str().unwrap();
    if let Some(answer) = answer {
        s.control.resolve(id, Some(json!({ "subtype": answer })));
    }
    switch.await.unwrap().unwrap();
    sent.extend(written(rx));
    sent
}

fn report(s: &ClaudeSession, subtype: &str, mode: &str, sink: &dyn SessionSink) {
    let event = json!({"type": "system", "subtype": subtype, "permissionMode": mode});
    crate::events::handle_stdout(s, format!("{event}\n").as_bytes(), sink);
}

#[tokio::test]
async fn a_chat_that_auto_refused_keeps_asking_while_it_plans() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    assert_eq!(switch_to_auto(&s, &mut rx, Some("error")).await, ["auto"]);
    let taken = switch_to_auto(&s, &mut rx, Some("success")).await;
    assert_eq!(taken, ["auto", LIFT]);
}

#[tokio::test]
async fn an_answer_that_grants_a_mode_that_asks_is_guarded_first() {
    let answer = |behavior: &str, mode| -> ControlResponse {
        let update = SetMode {
            mode,
            destination: Session,
        };
        serde_json::from_value(json!({
            "requestId": "r", "toolUseId": "t", "behavior": behavior,
            "updatedPermissions": [update],
        }))
        .unwrap()
    };
    for (behavior, mode, guarded) in [
        ("allow", PermissionMode::AcceptEdits, true),
        ("allow", PermissionMode::Default, true),
        ("allow", PermissionMode::Plan, false),
        ("deny", PermissionMode::AcceptEdits, false),
    ] {
        let (s, mut rx) = unattended(LaunchBypass::Harmless);
        s.respond_to_permission(answer(behavior, mode))
            .await
            .unwrap();
        let mut expected = Vec::new();
        expected.extend(guarded.then_some(GUARD));
        expected.push("control_response");
        assert_eq!(written(&mut rx), expected, "{behavior} {mode:?}");
    }

    let (s, mut rx) = unattended(LaunchBypass::Harmless);
    s.respond_to_permission(answer("allow", PermissionMode::AcceptEdits))
        .await
        .unwrap();
    written(&mut rx);
    s.set_plan_mode(false).await.unwrap();
    assert_eq!(written(&mut rx), ["bypassPermissions", LIFT]);
}

#[tokio::test]
async fn an_older_cli_refuses_what_it_cannot_keep_asking_for() {
    let old = CliCapabilities::default();
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    s.reset_plan_guard(LaunchBypass::of(Some(Interactive), old));
    let refused = s.set_permission_mode(Yolo).await.unwrap_err();
    assert!(refused.to_string().contains("Update Claude Code"));
    assert_eq!(base(&s), "default");
    s.set_plan_mode(true).await.unwrap();
    assert_eq!(written(&mut rx), ["plan"]);

    for (tightened, back) in [
        (Interactive, vec!["bypassPermissions", LIFT, "plan"]),
        (Auto, vec!["bypassPermissions", "plan"]),
    ] {
        let (s, mut rx) = unattended(LaunchBypass::of(Some(Yolo), old));
        s.set_plan_mode(true).await.unwrap();
        written(&mut rx);
        if tightened == Auto {
            switch_to_auto(&s, &mut rx, Some("success")).await;
        } else {
            s.set_permission_mode(tightened).await.unwrap();
        }
        written(&mut rx);
        let refused = s.set_plan_mode(true).await.expect_err("plan refused");
        assert!(refused.to_string().contains("Start the session again"));
        assert!(written(&mut rx).is_empty(), "{tightened:?}");
        s.set_permission_mode(Yolo).await.unwrap();
        s.set_plan_mode(true).await.unwrap();
        assert_eq!(written(&mut rx), back, "{tightened:?}");
    }
}

#[path = "session_tests_plan_guard_tests_refused.rs"]
mod refused;
