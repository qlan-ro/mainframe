use super::*;

#[tokio::test]
async fn dropping_a_request_removes_its_pending_entry() {
    let channel = ControlRequestChannel::new("session".into());
    let (tx, mut rx) = StdinTx::channel(1);
    let request = json!({"subtype": "get_settings"});
    let mut pending = Box::pin(channel.send_awaiting(
        Some(&tx),
        &request,
        SendAwaitingOpts {
            label: "get_settings".into(),
            timeout_ms: None,
            is_terminal: None,
        },
    ));
    let bytes = tokio::select! {
        _ = &mut pending => panic!("request resolved before a response"),
        bytes = rx.recv() => bytes.unwrap(),
    };
    let frame: Value = serde_json::from_slice(&bytes).unwrap();
    drop(pending);
    assert!(!channel.resolve(
        frame["request_id"].as_str().unwrap(),
        Some(json!({"subtype": "success"}))
    ));
    assert!(channel.pending.lock_recover().is_empty());
}
