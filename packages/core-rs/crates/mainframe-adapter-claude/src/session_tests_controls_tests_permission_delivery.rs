use super::*;

#[tokio::test]
async fn permission_answer_requires_open_stdin() {
    let s = session();
    s.set_child_for_test(dummy_child());
    for stdin in [None, {
        let (tx, rx) = StdinTx::channel(1);
        drop(rx);
        Some(tx)
    }] {
        s.set_stdin_for_test(stdin);
        let response = serde_json::from_value(json!({
            "requestId": "request", "toolUseId": "tool", "behavior": "allow"
        }))
        .unwrap();
        assert!(matches!(
            s.respond_to_permission(response).await,
            Err(AdapterError::NotSpawned(_))
        ));
    }
}
