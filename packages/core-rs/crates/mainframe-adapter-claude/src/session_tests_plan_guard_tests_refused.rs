//! What the CLI turns down: Auto in a process that runs everything, and the setting
//! that keeps a plan asking.

use super::*;
use crate::events::tests::RecordingSink;

fn report(s: &ClaudeSession, mode: &str, sink: &dyn SessionSink) {
    let event = json!({"type": "system", "subtype": "status", "permissionMode": mode});
    crate::events::handle_stdout(s, format!("{event}\n").as_bytes(), sink);
}

#[tokio::test]
async fn a_process_that_runs_everything_asks_once_auto_is_refused() {
    use LaunchBypass::{Harmless, SkipsPlanApprovals};
    for (chat, cli, bypass, sent) in [
        ("bypassPermissions", None, Harmless, vec![GUARD, "default"]),
        (
            "bypassPermissions",
            Some("plan"),
            Harmless,
            vec![GUARD, "default", "plan"],
        ),
        (
            "bypassPermissions",
            Some("plan"),
            SkipsPlanApprovals,
            vec![GUARD, "default"],
        ),
        // An earlier switch to Auto that the CLI never answered.
        (
            "auto",
            Some("bypassPermissions"),
            Harmless,
            vec![GUARD, "default"],
        ),
    ] {
        let (s, mut rx) = unattended(bypass);
        *s.base_permission_mode.lock_recover() = chat.into();
        if let Some(cli) = cli {
            report(&s, cli, &NullSink);
        }
        let after = switch_to_auto(&s, &mut rx, "error").await;
        assert_eq!(after, sent, "{chat}, {cli:?}, {bypass:?}");
    }
}

/// Answers the guard waiting on stdin and returns what follows it.
fn answer_guard(s: &ClaudeSession, rx: &mut mpsc::Receiver<Vec<u8>>, answer: &str) -> Vec<String> {
    let line = rx.try_recv().unwrap();
    assert_eq!(short(&line), GUARD);
    let request: Value = serde_json::from_slice(&line).unwrap();
    let raw = json!({"subtype": answer, "error": "unknown setting"});
    let id = request["request_id"].as_str().unwrap();
    assert!(s.control.resolve(id, Some(raw)));
    written(rx)
}

#[tokio::test]
async fn a_chat_that_asks_does_not_plan_without_its_guard() {
    let (s, mut rx) = unattended(LaunchBypass::Harmless);
    let sink = Arc::new(RecordingSink::default());
    let active: Arc<dyn SessionSink> = sink.clone();
    s.permission_report.lock_recover().sink = Some(Arc::downgrade(&active));

    // A new process, started while its chat plans.
    *s.base_permission_mode.lock_recover() = "acceptEdits".into();
    s.guard_new_process().unwrap();
    assert_eq!(answer_guard(&s, &mut rx, "error"), ["acceptEdits"]);
    let told = sink.all("on_cli_message");
    assert!(told[0].as_str().unwrap().contains("plan mode is off"));

    let refused = s.set_plan_mode(true).await.unwrap_err();
    assert!(refused.to_string().contains("plan mode is off"));
    assert!(written(&mut rx).is_empty());
    report(&s, "plan", &*sink);
    assert_eq!(written(&mut rx), ["acceptEdits"], "the agent began a plan");

    s.set_permission_mode(Yolo).await.unwrap();
    s.set_plan_mode(true).await.unwrap();
    assert_eq!(written(&mut rx), ["bypassPermissions", "plan"]);

    s.set_permission_mode(Interactive).await.unwrap();
    assert_eq!(answer_guard(&s, &mut rx, "success"), ["default"]);
    s.set_plan_mode(true).await.unwrap();
    assert_eq!(written(&mut rx), ["plan"], "a later switch tries again");
}
