use super::*;
#[tokio::test]
async fn set_permission_mode_maps_yolo_to_bypass_permissions() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    s.set_permission_mode(ExecutionMode::Yolo).await.unwrap();
    assert_eq!(read_json(&mut rx)["request"]["mode"], "bypassPermissions");
}

#[tokio::test]
async fn set_permission_mode_throws_when_not_spawned() {
    let s = session();
    let err = s
        .set_permission_mode(ExecutionMode::Default)
        .await
        .unwrap_err();
    assert!(err.to_string().contains("not spawned"));
}

#[tokio::test]
async fn each_control_request_has_a_unique_request_id() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    s.set_permission_mode(ExecutionMode::Default).await.unwrap();
    let id1 = read_json(&mut rx)["request_id"]
        .as_str()
        .unwrap()
        .to_string();
    let s2 = s.clone();
    let pending = tokio::spawn(async move { s2.set_model("claude-opus-4-6".to_string()).await });
    let bytes = tokio::time::timeout(Duration::from_secs(10), rx.recv())
        .await
        .unwrap()
        .unwrap();
    let payload = serde_json::from_slice::<Value>(&bytes).unwrap();
    let id2 = payload["request_id"].as_str().unwrap().to_string();
    assert!(s.control.resolve(
        &id2,
        Some(json!({ "request_id": id2, "subtype": "success" }))
    ));
    pending.await.unwrap().unwrap();
    assert_ne!(id1, id2);
}

#[tokio::test]
async fn set_permission_mode_sends_control_request_payload() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    s.set_permission_mode(ExecutionMode::Default).await.unwrap();
    let payload = read_json(&mut rx);
    assert_eq!(payload["type"], "control_request");
    assert!(payload["request_id"].as_str().is_some());
    assert_eq!(payload["request"]["subtype"], "set_permission_mode");
    assert_eq!(payload["request"]["mode"], "default");
}

#[tokio::test]
async fn leaving_plan_mode_restores_auto() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    *s.base_permission_mode.lock_recover() = "auto".into();

    s.set_plan_mode(true).await.unwrap();
    assert_eq!(read_json(&mut rx)["request"]["mode"], "plan");

    s.set_plan_mode(false).await.unwrap();
    assert_eq!(read_json(&mut rx)["request"]["mode"], "auto");
}

#[tokio::test]
async fn set_model_throws_when_not_spawned() {
    let s = session();
    let err = s
        .set_model("claude-opus-4-6".to_string())
        .await
        .unwrap_err();
    assert!(err.to_string().contains("not spawned"));
}

#[tokio::test]
async fn set_model_sends_control_request_and_awaits_success() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let s2 = s.clone();
    let pending =
        tokio::spawn(async move { s2.set_model("claude-sonnet-4-5-20250929".to_string()).await });
    let bytes = tokio::time::timeout(Duration::from_secs(10), rx.recv())
        .await
        .unwrap()
        .unwrap();
    let payload = serde_json::from_slice::<Value>(&bytes).unwrap();
    let request_id = payload["request_id"].as_str().unwrap();
    assert_eq!(payload["request"]["subtype"], "set_model");
    assert_eq!(payload["request"]["model"], "claude-sonnet-4-5-20250929");
    assert!(s.control.resolve(
        request_id,
        Some(json!({ "request_id": request_id, "subtype": "success" }))
    ));
    pending.await.unwrap().unwrap();
}

#[tokio::test]
async fn the_applied_effort_is_the_last_one_the_cli_accepted() {
    use AdapterError::{NotSpawned, StdinFull};
    use mainframe_types::adapter::EffortLevel::{High, Low};
    for (case, at_spawn, live, expected) in [
        (
            "accepted",
            ["success", "success"],
            Low,
            [Some(High), Some(Low)],
        ),
        (
            "refused live",
            ["success", "error"],
            Low,
            [Some(High), Some(High)],
        ),
        (
            "refused at spawn",
            ["error", "success"],
            Low,
            [None, Some(Low)],
        ),
    ] {
        let s = session();
        let mut rx = spawned_with_stdin(&s);
        let mut options = spawn_opts(None);
        options.tuning = Some(tuning(High));
        s.apply_spawn_tuning(&options);
        assert_eq!(s.effort().applied, None, "{case}: before any answer");
        let [spawned, changed] = at_spawn;
        answer(&s, &read_json(&mut rx), spawned);
        assert_eq!(s.effort().applied, Some(expected[0]), "{case}: at spawn");

        let s2 = s.clone();
        let change = tokio::spawn(async move { s2.apply_tuning(tuning(live)).await });
        let request = rx.recv().await.unwrap();
        answer(&s, &serde_json::from_slice(&request).unwrap(), changed);
        let accepted = change.await.unwrap().is_ok();
        assert_eq!(accepted, changed == "success", "{case}");
        assert_eq!(s.effort().applied, Some(expected[1]), "{case}: live");

        let (full, _unread) = StdinTx::channel(1);
        full.try_write(vec![b'x']).unwrap();
        s.set_stdin_for_test(None);
        let missing = s.apply_tuning(tuning(High)).await;
        s.set_stdin_for_test(Some(full));
        let errors = (missing, s.apply_tuning(tuning(High)).await);
        let distinct = matches!(errors, (Err(NotSpawned(_)), Err(StdinFull(_))));
        assert!(distinct, "{case}: {errors:?}");
        let _held_around_sink_calls = s.state();
        assert_eq!(s.effort().next, Some(expected[1]), "{case}: unsent");
    }
}

fn tuning(effort: mainframe_types::adapter::EffortLevel) -> ResolvedTuning {
    ResolvedTuning {
        effort: Some(effort),
        fast: false,
        ultracode: false,
        adaptive_thinking: false,
    }
}

fn answer(s: &ClaudeSession, request: &Value, subtype: &str) {
    assert_eq!(request["request"]["subtype"], "apply_flag_settings");
    let id = request["request_id"].as_str().unwrap();
    assert!(s.control.resolve(id, Some(json!({ "subtype": subtype }))));
}

#[tokio::test]
async fn live_auto_uses_its_control_response() {
    use crate::events::tests::RecordingSink;

    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let sink = Arc::new(RecordingSink::default());
    let active_sink: Arc<dyn SessionSink> = sink.clone();
    s.permission_report.lock_recover().sink = Some(Arc::downgrade(&active_sink));
    s.record_permission_mode(Some(PermissionMode::Default), false, &*sink);

    for (response, delayed_status, effective, refusals) in [
        ("error", false, PermissionMode::Default, 1),
        ("success", true, PermissionMode::Auto, 1),
        ("error", false, PermissionMode::Auto, 2),
    ] {
        let session = s.clone();
        let pending =
            tokio::spawn(async move { session.set_permission_mode(ExecutionMode::Auto).await });
        let bytes = tokio::time::timeout(Duration::from_secs(1), rx.recv())
            .await
            .unwrap()
            .unwrap();
        let payload: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(payload["request"]["subtype"], "set_permission_mode");
        assert_eq!(payload["request"]["mode"], "auto");
        assert!(!pending.is_finished());

        if delayed_status {
            s.record_permission_mode(Some(PermissionMode::AcceptEdits), false, &*sink);
            assert_eq!(sink.auto_refusals(), 1);
        }
        crate::events::handle_control_response_event(
            &s,
            &json!({"response": {"request_id": payload["request_id"], "subtype": response}}),
            &*sink,
        );
        if response == "success" {
            assert_eq!(
                s.permission_report.lock_recover().effective,
                Some(PermissionMode::Auto)
            );
        }
        pending.await.unwrap().unwrap();
        assert_eq!(
            s.permission_report.lock_recover().effective,
            Some(effective)
        );
        assert_eq!(sink.auto_refusals(), refusals);
        assert_eq!(s.base_permission_mode.lock_recover().as_str(), "auto");
    }
    s.record_permission_mode(Some(PermissionMode::AcceptEdits), false, &*sink);
    assert_eq!(
        s.permission_report.lock_recover().effective,
        Some(PermissionMode::AcceptEdits)
    );
    assert_eq!(sink.auto_refusals(), 2);
}

#[tokio::test]
async fn unrecognised_live_auto_response_keeps_previous_mode() {
    use crate::events::tests::RecordingSink;

    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let sink = Arc::new(RecordingSink::default());
    let active_sink: Arc<dyn SessionSink> = sink.clone();
    s.permission_report.lock_recover().sink = Some(Arc::downgrade(&active_sink));

    let session = s.clone();
    let pending =
        tokio::spawn(async move { session.set_permission_mode(ExecutionMode::Auto).await });
    let bytes = tokio::time::timeout(Duration::from_secs(1), rx.recv())
        .await
        .unwrap()
        .unwrap();
    let payload: Value = serde_json::from_slice(&bytes).unwrap();
    crate::events::handle_control_response_event(
        &s,
        &json!({"response": {"request_id": payload["request_id"], "subtype": "unknown"}}),
        &*sink,
    );
    pending.await.unwrap().unwrap();
    assert_eq!(s.effective_permission_mode(), Some(PermissionMode::Default));
    assert_eq!(sink.auto_refusals(), 0);
    assert_eq!(s.base_permission_mode.lock_recover().as_str(), "auto");
}

#[tokio::test]
async fn leaving_planning_tracks_the_auto_response() {
    use crate::events::tests::RecordingSink;

    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let sink = Arc::new(RecordingSink::default());
    let active_sink: Arc<dyn SessionSink> = sink.clone();
    s.permission_report.lock_recover().sink = Some(Arc::downgrade(&active_sink));
    *s.base_permission_mode.lock_recover() = "auto".into();
    s.record_permission_mode(Some(PermissionMode::Plan), false, &*sink);

    let session = s.clone();
    let pending = tokio::spawn(async move { session.set_plan_mode(false).await });
    let bytes = tokio::time::timeout(Duration::from_secs(1), rx.recv())
        .await
        .unwrap()
        .unwrap();
    let payload: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(payload["request"]["mode"], "auto");
    crate::events::handle_control_response_event(
        &s,
        &json!({"response": {"request_id": payload["request_id"], "subtype": "error"}}),
        &*sink,
    );
    pending.await.unwrap().unwrap();
    assert_eq!(s.effective_permission_mode(), Some(PermissionMode::Plan));
    assert_eq!(sink.auto_refusals(), 1);
}

#[cfg(test)]
#[path = "session_tests_controls_tests_permission_delivery.rs"]
mod tests_permission_delivery;

#[cfg(test)]
#[path = "session_tests_controls_tests_mode_delivery.rs"]
mod tests_mode_delivery;

#[cfg(test)]
#[path = "session_tests_controls_tests_cancel_error.rs"]
mod tests_cancel_error;
