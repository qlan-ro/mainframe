use super::{
    tests::{session, spawned_with_stdin},
    *,
};

#[tokio::test]
async fn reads_the_live_model_without_sending_a_user_turn() {
    let session = session();
    let mut writes = spawned_with_stdin(&session);
    let other = session.clone();
    let result = tokio::spawn(async move { other.effective_model().await });
    let bytes = writes.recv().await.unwrap();
    let request: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(request["request"]["subtype"], "get_settings");
    let id = request["request_id"].as_str().unwrap();
    session.control.resolve(
        id,
        Some(json!({"subtype":"success", "response":{
            "applied":{"model":"claude-fable-5-1"}
        }})),
    );
    assert_eq!(result.await.unwrap().as_deref(), Some("claude-fable-5-1"));
}

#[tokio::test]
async fn proxy_runtime_model_keeps_its_endpoint_namespace() {
    let session = session();
    session.shared.endpoint.store(true, Ordering::SeqCst);
    let mut writes = spawned_with_stdin(&session);
    let other = session.clone();
    let result = tokio::spawn(async move { other.effective_model().await });
    let bytes = writes.recv().await.unwrap();
    let request: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(request["request"]["subtype"], "get_settings");
    session.control.resolve(
        request["request_id"].as_str().unwrap(),
        Some(json!({
            "subtype":"success", "response":{"applied":{"model":"gpt-5.6-sol"}}
        })),
    );

    assert_eq!(
        result.await.unwrap().as_deref(),
        Some("cliproxy/gpt-5.6-sol")
    );
}

#[test]
fn model_restart_requirement_uses_the_running_endpoint() {
    let session = session();
    for (proxy, requested, restart) in [
        (false, "claude-opus-5-5", false),
        (false, "cliproxy/gpt-5.6-sol", true),
        (true, "claude-opus-5-5", true),
        (true, "cliproxy/kimi-k3", false),
        (true, "default", true),
        (false, "default", false),
    ] {
        session.shared.endpoint.store(proxy, Ordering::SeqCst);
        assert_eq!(
            session.model_requires_restart(requested),
            restart,
            "proxy={proxy}, requested={requested}"
        );
    }
}

#[test]
fn proxy_model_switch_restarts_only_when_the_window_changes() {
    let session = session();
    session.set_endpoint_for_test();
    for (current, requested, restart) in [
        ("gpt-5.6-sol", "gpt-6.2-sol", true),
        ("gpt-5.6-sol", "kimi-k3", true),
        ("kimi-k3", "gpt-5.6-sol", true),
        ("gpt-5.6-sol", "gpt-5.4-mini", false),
        ("kimi-k3", "kimi-k2", false),
    ] {
        session.record_chosen_model(Some(&cliproxy::namespaced(current)));
        assert_eq!(
            session.model_requires_restart(&cliproxy::namespaced(requested)),
            restart,
            "{current} to {requested}"
        );
    }
}

#[tokio::test]
async fn selecting_cli_settings_resolves_configuration_before_switching_live_model() {
    let session = session();
    let dir = tempfile::tempdir().unwrap();
    let exe = dir.path().join("configured-claude");
    mainframe_runtime::test_support::write_shell_script(&exe, r#"#!/bin/sh
read -r request
printf '%s\n' '{"type":"control_response","response":{"request_id":"effective-model","subtype":"success","response":{"applied":{"model":"claude-fable-5-1"}}}}'
"#).unwrap();
    *session.executable.lock().unwrap() = exe.to_string_lossy().into_owned();
    let mut writes = spawned_with_stdin(&session);
    let other = session.clone();
    let result = tokio::spawn(async move { other.set_model("default".into()).await });
    let bytes = tokio::time::timeout(std::time::Duration::from_secs(5), writes.recv())
        .await
        .unwrap()
        .unwrap();
    let request: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(request["request"]["model"], "claude-fable-5-1");
    let id = request["request_id"].as_str().unwrap();
    session
        .control
        .resolve(id, Some(json!({"subtype":"success"})));
    result.await.unwrap().unwrap();
    assert_eq!(
        AdapterSession::effort(&*session).model.as_deref(),
        Some("claude-fable-5-1")
    );
}

#[tokio::test]
async fn refreshing_the_context_usage_asks_the_cli_for_it() {
    let session = session();
    let mut writes = spawned_with_stdin(&session);
    AdapterSession::refresh_context_usage(&*session);
    let request: Value = serde_json::from_slice(&writes.try_recv().unwrap()).unwrap();
    assert_eq!(request["request"]["subtype"], "get_context_usage");
}
