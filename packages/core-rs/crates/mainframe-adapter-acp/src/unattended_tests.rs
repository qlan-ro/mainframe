use super::*;
use mainframe_types::adapter::{ControlBehavior, SessionSpawnOptions};

#[tokio::test]
async fn google_unattended_approves_tools_and_keeps_forms_and_plan_gated() {
    let fixture = Fixture::new();
    let s = fixture.session(false);
    let (tx, mut rx) = mpsc::unbounded_channel();
    s.spawn(
        Some(
            serde_json::from_value::<SessionSpawnOptions>(json!({"permissionMode":"yolo"}))
                .unwrap(),
        ),
        Some(Arc::new(Sink(tx, false))),
    )
    .await
    .unwrap();
    assert_eq!(event(&mut rx).await, "session-one");

    for (scenario, manual) in [
        ("prefer-once", None),
        ("always-only", None),
        ("reject-only", Some("no")),
        ("plan", Some("once")),
        ("after-plan", None),
        ("back-to-auto", Some("once")),
        ("switch-with-open-card", Some("always")),
    ] {
        match scenario {
            "plan" => s.set_plan_mode(true).await.unwrap(),
            "after-plan" => s.set_plan_mode(false).await.unwrap(),
            "back-to-auto" => s.set_permission_mode(ExecutionMode::Auto).await.unwrap(),
            _ => {}
        }
        check_permission_turn(s.as_ref(), &mut rx, scenario, manual).await;
    }
    s.send_message("stop".into(), vec![], None).await.unwrap();
    let form = event(&mut rx).await;
    assert_eq!(form["toolName"], "AskUserQuestion");
    s.interrupt().await.unwrap();
    assert_eq!(event(&mut rx).await["cancel"], form["requestId"]);
    assert_eq!(event(&mut rx).await, "interrupted");
    s.kill().await.unwrap();
}

async fn check_permission_turn(
    s: &dyn AdapterSession,
    rx: &mut UnboundedReceiver<Value>,
    scenario: &str,
    manual: Option<&str>,
) {
    s.send_message(format!("permissions {scenario}"), vec![], None)
        .await
        .unwrap();
    assert_eq!(event(rx).await["name"], "List files", "{scenario}");
    if let Some(option) = manual {
        let gate = event(rx).await;
        assert_eq!(gate["toolUseId"], scenario);
        if scenario == "switch-with-open-card" {
            s.set_permission_mode(ExecutionMode::Yolo).await.unwrap();
        }
        let mut answer = answer(&gate, json!({"acpOptionId": option}));
        if option == "no" {
            answer.behavior = ControlBehavior::Deny;
        }
        s.respond_to_permission(answer).await.unwrap();
    }
    assert_eq!(event(rx).await["content"], "file", "{scenario}");
    if scenario == "switch-with-open-card" {
        assert_eq!(event(rx).await["name"], "List files", "{scenario}");
        assert_eq!(event(rx).await["content"], "file", "{scenario}");
    }
    let form = event(rx).await;
    assert_eq!(form["toolName"], "AskUserQuestion", "{scenario}");
    answer_form(s, &form).await;
    assert_eq!(event(rx).await, "success", "{scenario}");
}
