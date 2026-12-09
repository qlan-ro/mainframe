use super::*;
use crate::prompt::BoxFuture;

fn daemon() -> DaemonInfo {
    DaemonInfo {
        version: "1.0.0".into(),
        heartbeat_interval_ms: 15_000,
    }
}

/// None of these tests exercise the prompt path — `prompt/tests.rs` owns
/// that — so a port that panics on contact proves the dispatcher never
/// touches it for the handshake/error/unknown-method flows.
struct UnusedPort;

impl PromptPort for UnusedPort {
    fn send_prompt<'a>(
        &'a self,
        _session_id: &'a str,
        _text: &'a str,
        _send_meta: mainframe_types::acp::extensions::PromptSendMeta,
    ) -> BoxFuture<'a, Result<crate::prompt::PromptAcceptance, crate::prompt::PromptError>> {
        unreachable!("no test in this module sends a prompt")
    }

    fn cancel<'a>(
        &'a self,
        _session_id: &'a str,
    ) -> BoxFuture<'a, Result<(), crate::prompt::PromptError>> {
        unreachable!("no test in this module cancels")
    }
}

async fn handle(text: &str, negotiated: bool) -> Option<String> {
    handle_frame_with_prompt(text, &daemon(), &UnusedPort, negotiated).await
}

#[tokio::test]
async fn unadvertised_notification_gets_no_reply() {
    let text = r#"{"jsonrpc":"2.0","method":"session/update","params":{}}"#;
    assert_eq!(handle(text, true).await, None);
}

/// The dispatcher is the only place that knows whether an `initialize`
/// succeeded; the socket shell reads that off the outcome rather than
/// re-parsing the reply.
async fn dispatch(text: &str, negotiated: bool) -> DispatchOutcome {
    let frame = rpc::parse_frame(text).expect("fixture frames parse");
    dispatch_with_prompt(frame, &daemon(), &UnusedPort, negotiated).await
}

#[tokio::test]
async fn an_unsupported_version_leaves_the_connection_unnegotiated() {
    let text = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":99,"info":{"name":"x","version":"1"}}}"#;
    assert!(!dispatch(text, false).await.negotiated);
}

#[tokio::test]
async fn a_non_initialize_reply_never_negotiates() {
    let text = r#"{"jsonrpc":"2.0","id":1,"method":"definitely/not-a-method","params":{}}"#;
    assert!(!dispatch(text, true).await.negotiated);
}

/// `turnRows` is advertised only to a client that asked for it, so every
/// other client's `initialize` reply is byte for byte what it was.
#[tokio::test]
async fn turn_rows_is_advertised_only_when_the_client_asks() {
    let plain = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":2,"info":{"name":"x","version":"1"}}}"#;
    let reply: serde_json::Value =
        serde_json::from_str(&handle(plain, false).await.unwrap()).unwrap();
    assert!(
        reply["result"]["_meta"]["_mainframe.dev"]
            .get("turnRows")
            .is_none()
    );
    let asking = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":2,"info":{"name":"x","version":"1"},"_meta":{"_mainframe.dev":{"turnRows":true}}}}"#;
    let reply: serde_json::Value =
        serde_json::from_str(&handle(asking, false).await.unwrap()).unwrap();
    assert_eq!(reply["result"]["_meta"]["_mainframe.dev"]["turnRows"], true);
}
