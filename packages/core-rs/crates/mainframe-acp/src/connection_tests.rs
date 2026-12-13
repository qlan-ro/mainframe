use super::*;

fn daemon() -> DaemonInfo {
    DaemonInfo {
        version: "1.0.0".into(),
        heartbeat_interval_ms: 15_000,
        scratch_root: None,
    }
}

/// What `text` dispatches to: whether it negotiated, and the reply.
fn dispatch(text: &str, negotiated: bool) -> (bool, Option<serde_json::Value>) {
    let frame = rpc::parse_frame(text).expect("the frame parses");
    let outcome = dispatch_frame(frame, &daemon(), negotiated);
    let reply = outcome.reply.map(|reply| serde_json::from_str(&reply));
    (outcome.negotiated, reply.transpose().expect("a JSON reply"))
}

/// The socket shell reads off the outcome whether an `initialize` succeeded.
#[test]
fn only_a_successful_initialize_negotiates() {
    let unsupported = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"info":{"name":"x","version":"1"}}}"#;
    assert!(!dispatch(unsupported, false).0);
    let unknown = r#"{"jsonrpc":"2.0","id":1,"method":"definitely/not-a-method","params":{}}"#;
    assert!(!dispatch(unknown, true).0);
    let notification = r#"{"jsonrpc":"2.0","method":"session/update","params":{}}"#;
    assert_eq!(dispatch(notification, true), (false, None));
}

/// Before a successful handshake every request but `initialize` is an
/// invalid request, and a notification gets nothing back.
#[test]
fn requests_before_initialize_are_invalid_requests() {
    let prompt = r#"{"jsonrpc":"2.0","id":3,"method":"session/list","params":{}}"#;
    let (negotiated, reply) = dispatch(prompt, false);
    assert!(!negotiated);
    let reply = reply.expect("a request gets a reply");
    assert_eq!(reply["id"], 3);
    assert_eq!(reply["error"]["code"], -32600);
    let cancel = r#"{"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"c"}}"#;
    assert_eq!(dispatch(cancel, false), (false, None));
}
