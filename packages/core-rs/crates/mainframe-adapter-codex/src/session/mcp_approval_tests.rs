use super::test_support::{Drawn, connected, handlers};
use super::*;

#[tokio::test]
async fn only_an_unattended_chat_runs_an_mcp_tool_without_asking() {
    let (session, _client, mut lines) = connected();
    let sink = Arc::new(Drawn::default());
    *session.sink.lock().unwrap() = sink.clone();
    let handlers = handlers(&session);
    for (mode, asks) in [
        (ExecutionMode::Default, true),
        (ExecutionMode::AcceptEdits, true),
        (ExecutionMode::Auto, true),
        (ExecutionMode::Yolo, false),
        (ExecutionMode::Default, true),
    ] {
        session.set_permission_mode(mode).await.unwrap();
        (handlers.on_request)(
            "mcpServer/elicitation/request".into(),
            json!({"serverName":"linear","mode":"form","message":"Allow it?",
                "_meta":{"codex_approval_kind":"mcp_tool_call","tool_name":"create_issue"}}),
            crate::types::RequestId::Number(9),
        );
        let asked = !std::mem::take(&mut *sink.permissions.lock().unwrap()).is_empty();
        assert_eq!(asked, asks, "{mode:?}");
        let reply = lines.try_recv().ok();
        let reply = reply.map(|line| serde_json::from_slice::<Value>(&line).unwrap());
        let accepted = json!({"action":"accept"});
        assert_eq!(
            reply.map(|r| r["result"].clone()),
            (!asks).then_some(accepted)
        );
    }
}
