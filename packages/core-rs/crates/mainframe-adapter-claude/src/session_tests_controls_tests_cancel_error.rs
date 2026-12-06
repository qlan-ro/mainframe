use super::*;

#[tokio::test(start_paused = true)]
async fn cancel_message_returns_correlated_error() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let cancel = s.cancel_queued_message("message".into());
    let (result, ()) = tokio::join!(cancel, async {
        let request = read_json(&mut rx);
        assert!(s.control.resolve(
            request["request_id"].as_str().unwrap(),
            Some(json!({"subtype": "error", "error": "cannot cancel"})),
        ));
    });
    assert!(
        matches!(result, Err(AdapterError::ControlFailed { subtype, reason })
        if subtype == "cancel_async_message" && reason == "cannot cancel")
    );
}
