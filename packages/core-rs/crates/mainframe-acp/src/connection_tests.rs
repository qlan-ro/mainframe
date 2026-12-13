use super::*;
use crate::prompt::BoxFuture;

fn daemon() -> DaemonInfo {
    DaemonInfo {
        version: "1.0.0".into(),
        heartbeat_interval_ms: 15_000,
        scratch_root: None,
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

/// What `text` dispatches to: whether it negotiated, and the reply.
async fn dispatch(text: &str, negotiated: bool) -> (bool, Option<serde_json::Value>) {
    let frame = rpc::parse_frame(text).expect("the frame parses");
    let outcome = dispatch_with_prompt(frame, &daemon(), &UnusedPort, negotiated).await;
    let reply = outcome.reply.map(|reply| serde_json::from_str(&reply));
    (outcome.negotiated, reply.transpose().expect("a JSON reply"))
}

/// The socket shell reads off the outcome whether an `initialize` succeeded.
#[tokio::test]
async fn only_a_successful_initialize_negotiates() {
    let unsupported = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"info":{"name":"x","version":"1"}}}"#;
    assert!(!dispatch(unsupported, false).await.0);
    let unknown = r#"{"jsonrpc":"2.0","id":1,"method":"definitely/not-a-method","params":{}}"#;
    assert!(!dispatch(unknown, true).await.0);
    let notification = r#"{"jsonrpc":"2.0","method":"session/update","params":{}}"#;
    assert_eq!(dispatch(notification, true).await, (false, None));
}

/// Before a successful handshake every request but `initialize` is an
/// invalid request, and a notification gets nothing back.
#[tokio::test]
async fn requests_before_initialize_are_invalid_requests() {
    let prompt = r#"{"jsonrpc":"2.0","id":3,"method":"session/list","params":{}}"#;
    let (negotiated, reply) = dispatch(prompt, false).await;
    assert!(!negotiated);
    let reply = reply.expect("a request gets a reply");
    assert_eq!(reply["id"], 3);
    assert_eq!(reply["error"]["code"], -32600);
    let cancel = r#"{"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"c"}}"#;
    assert_eq!(dispatch(cancel, false).await, (false, None));
}
