use super::*;

fn daemon() -> DaemonInfo {
    DaemonInfo {
        version: "1.0.0".into(),
        heartbeat_interval_ms: 15_000,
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
    let unsupported = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":99,"info":{"name":"x","version":"1"}}}"#;
    assert!(!dispatch(unsupported, false).0);
    let unknown = r#"{"jsonrpc":"2.0","id":1,"method":"definitely/not-a-method","params":{}}"#;
    assert!(!dispatch(unknown, true).0);
    let notification = r#"{"jsonrpc":"2.0","method":"session/update","params":{}}"#;
    assert_eq!(dispatch(notification, true), (false, None));
}

/// `turnRows` is advertised only to a client that asked for it, so every
/// other client's `initialize` reply is byte for byte what it was.
#[test]
fn turn_rows_is_advertised_only_when_the_client_asks() {
    let plain = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":2,"info":{"name":"x","version":"1"}}}"#;
    let asking = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":2,"info":{"name":"x","version":"1"},"_meta":{"_mainframe.dev":{"turnRows":true}}}}"#;
    for (text, advertised) in [(plain, None), (asking, Some(&true.into()))] {
        let (_, reply) = dispatch(text, false);
        let reply = reply.expect("a reply");
        let capabilities = &reply["result"]["_meta"]["_mainframe.dev"];
        assert_eq!(capabilities.get("turnRows"), advertised, "{text}");
    }
}

/// A client learns the delivery modes from the standard prompt capability,
/// and the shape is the one the TypeScript client pins.
#[test]
fn the_delivery_modes_ride_the_standard_prompt_capability() {
    let initialize = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":2,"info":{"name":"x","version":"1"}}}"#;
    let (_, reply) = dispatch(initialize, false);
    let prompt = &reply.expect("a reply")["result"]["capabilities"]["session"]["prompt"];
    let mut pinned: serde_json::Value = serde_json::from_str(include_str!(
        "../../mainframe-types/tests/fixtures/acp/extensions.prompt-capabilities.json"
    ))
    .expect("the fixture parses");
    pinned
        .as_object_mut()
        .expect("an object")
        .remove("_provenance");
    assert_eq!(prompt["_meta"]["_mainframe.dev"], pinned);
}
