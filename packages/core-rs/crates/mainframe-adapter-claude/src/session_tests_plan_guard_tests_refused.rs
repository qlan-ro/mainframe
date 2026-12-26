//! What the CLI turns down: Auto in a process that runs everything, and the setting
//! that keeps a plan asking.

use super::*;
use crate::events::tests::RecordingSink;

/// A session whose sink records what the person is told.
fn told(s: &ClaudeSession) -> Arc<RecordingSink> {
    let sink = Arc::new(RecordingSink::default());
    let active: Arc<dyn SessionSink> = sink.clone();
    s.permission_report.lock_recover().sink = Some(Arc::downgrade(&active));
    sink
}

#[tokio::test(start_paused = true)]
async fn a_process_that_runs_everything_asks_before_auto_is_answered() {
    use LaunchBypass::{Harmless, SkipsPlanApprovals};
    for (chat, cli, bypass) in [
        ("bypassPermissions", None, Harmless),
        ("bypassPermissions", Some("plan"), Harmless),
        ("bypassPermissions", Some("plan"), SkipsPlanApprovals),
        ("auto", Some("bypassPermissions"), Harmless),
    ] {
        for (answer, runs, lifted, refusals) in [
            (Some("success"), PermissionMode::Auto, true, 0),
            (Some("error"), PermissionMode::Default, false, 1),
            (None, PermissionMode::Default, false, 0),
        ] {
            let case = format!("{chat}, {cli:?}, {bypass:?}, {answer:?}");
            let (s, mut rx) = unattended(bypass);
            // It started in Auto, and no turn has reported a mode yet.
            s.reset_permission_report("auto", false);
            let sink = told(&s);
            *s.base_permission_mode.lock_recover() = chat.into();
            if let Some(cli) = cli {
                report(&s, "status", cli, &*sink);
            }
            let mut expected = vec![GUARD, "default", "auto"];
            expected.extend(lifted.then_some(LIFT));
            assert_eq!(
                switch_to_auto(&s, &mut rx, answer).await,
                expected,
                "{case}"
            );
            assert_eq!(s.effective_permission_mode(), Some(runs), "{case}");
            assert_eq!(sink.auto_refusals(), refusals, "{case}");
        }
    }
}

#[tokio::test]
async fn a_chat_set_to_auto_is_guarded_while_the_cli_reports_a_mode_that_asks() {
    let (s, mut rx) = unattended(LaunchBypass::Harmless);
    *s.base_permission_mode.lock_recover() = "auto".into();
    s.reset_permission_report("auto", false);
    for (subtype, mode, sent, turned_down) in [
        ("init", "default", vec![GUARD], true),
        ("status", "plan", vec![], true),
        ("status", "auto", vec![LIFT], false),
        ("status", "plan", vec![], false),
        ("status", "acceptEdits", vec![GUARD], true),
    ] {
        report(&s, subtype, mode, &NullSink);
        assert_eq!(written(&mut rx), sent, "{subtype} {mode}");
        assert_eq!(s.auto_turned_down(), turned_down, "{subtype} {mode}");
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
    let sink = told(&s);

    // A new process, started while its chat plans.
    *s.base_permission_mode.lock_recover() = "acceptEdits".into();
    s.guard_new_process().unwrap();
    assert_eq!(answer_guard(&s, &mut rx, "error"), ["acceptEdits"]);
    let messages = sink.all("on_cli_message");
    assert!(messages[0].as_str().unwrap().contains("plan mode is off"));

    let refused = s.set_plan_mode(true).await.unwrap_err();
    assert!(refused.to_string().contains("plan mode is off"));
    assert!(written(&mut rx).is_empty());
    report(&s, "status", "plan", &*sink);
    assert_eq!(written(&mut rx), ["acceptEdits"], "the agent began a plan");

    s.set_permission_mode(Yolo).await.unwrap();
    s.set_plan_mode(true).await.unwrap();
    assert_eq!(written(&mut rx), ["bypassPermissions", "plan"]);

    s.set_permission_mode(Interactive).await.unwrap();
    assert_eq!(answer_guard(&s, &mut rx, "error"), ["default", "default"]);
    s.set_permission_mode(AcceptEdits).await.unwrap();
    let refused = s.set_plan_mode(true).await;
    refused.expect_err("Claude hasn't taken the setting yet");
    assert_eq!(answer_guard(&s, &mut rx, "success"), ["acceptEdits"]);
    s.set_plan_mode(true).await.unwrap();
    assert_eq!(written(&mut rx), ["plan"], "a later switch tries again");
}
