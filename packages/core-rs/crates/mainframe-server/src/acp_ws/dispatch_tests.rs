//! Inbound routing: the `initialize` opt-ins a connection records and the
//! session detach.

use mainframe_types::acp::jsonrpc::{JsonRpcRequest, RequestId};
use serde_json::json;

use super::*;

fn daemon() -> DaemonInfo {
    DaemonInfo {
        version: "1.0.0".into(),
        heartbeat_interval_ms: 15_000,
        scratch_root: None,
    }
}

fn initialize_request(id: i64, opt_in: Option<bool>) -> JsonRpcRequest {
    let mut params = json!({
        "protocolVersion": mainframe_types::acp::session::PINNED_PROTOCOL_VERSION,
        "info": { "name": "mainframe-ui", "title": "Mainframe", "version": "2.2.0" },
        "capabilities": {},
    });
    if let Some(opt_in) = opt_in {
        params["capabilities"]["_meta"] =
            json!({ "_mainframe.dev": { "revisionCursors": opt_in } });
    }
    JsonRpcRequest {
        jsonrpc: "2.0".into(),
        id: Some(RequestId::Number(id)),
        method: "initialize".into(),
        params: Some(params),
    }
}

/// A successful `initialize` whose `capabilities._meta` opts in also marks the connection
/// — the same call that marks it negotiated.
#[tokio::test]
async fn a_successful_initialize_with_the_opt_in_meta_marks_the_connection() {
    let ctx = AppCtx::test_ctx();
    let (_id, connection, _rx) = ctx.chat.facade_hub.register("mock-cli".to_string());

    handle_inbound(
        &serde_json::to_string(&initialize_request(1, Some(true))).unwrap(),
        &daemon(),
        &ctx,
        &connection,
    )
    .await;

    assert!(connection.is_negotiated());
    assert!(connection.is_revision_cursors_opted_in());
}

/// An `initialize` with no opt-in key negotiates normally but does not mark
/// revision-cursor support — byte-identical to a client that predates
/// revision cursors.
#[tokio::test]
async fn an_initialize_without_the_opt_in_meta_leaves_revision_cursors_off() {
    let ctx = AppCtx::test_ctx();
    let (_id, connection, _rx) = ctx.chat.facade_hub.register("mock-cli".to_string());

    handle_inbound(
        &serde_json::to_string(&initialize_request(1, None)).unwrap(),
        &daemon(),
        &ctx,
        &connection,
    )
    .await;

    assert!(connection.is_negotiated());
    assert!(!connection.is_revision_cursors_opted_in());
}

/// An unsupported protocol version fails to negotiate — the opt-in must not
/// be marked for a handshake that did not succeed, even if the client asked.
#[tokio::test]
async fn a_failed_initialize_does_not_mark_the_opt_in() {
    let ctx = AppCtx::test_ctx();
    let (_id, connection, _rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
    let mut request = initialize_request(1, Some(true));
    if let Some(params) = request.params.as_mut() {
        params["protocolVersion"] = json!(1);
    }

    handle_inbound(
        &serde_json::to_string(&request).unwrap(),
        &daemon(),
        &ctx,
        &connection,
    )
    .await;

    assert!(!connection.is_negotiated());
    assert!(!connection.is_revision_cursors_opted_in());
}

fn binary_initialize(opt_in: serde_json::Value) -> String {
    let mut request = initialize_request(1, None);
    request.params.as_mut().unwrap()["capabilities"]["_meta"] =
        json!({ "_mainframe.dev": { "binaryHistoryFrames": opt_in } });
    serde_json::to_string(&request).unwrap()
}

/// Binary history frames are negotiated like the other opt-ins: only a client
/// that sets the key to `true` in a successful `initialize` gets them, and
/// the daemon advertises the capability so a client can tell.
#[tokio::test]
async fn binary_history_frames_are_opt_in_per_connection() {
    let ctx = AppCtx::test_ctx();
    for (opt_in, expected) in [
        (json!(true), true),
        (json!(false), false),
        (json!("yes"), false),
    ] {
        let (_id, connection, _rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
        let reply = handle_inbound(&binary_initialize(opt_in), &daemon(), &ctx, &connection).await;
        assert_eq!(connection.is_binary_history_frames_opted_in(), expected);
        let reply: serde_json::Value = serde_json::from_str(&reply.unwrap()).unwrap();
        assert_eq!(
            reply["result"]["capabilities"]["_meta"]["_mainframe.dev"]["binaryHistoryFrames"],
            true
        );
    }
    let (_id, connection, _rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
    handle_inbound(
        &serde_json::to_string(&initialize_request(1, None)).unwrap(),
        &daemon(),
        &ctx,
        &connection,
    )
    .await;
    assert!(!connection.is_binary_history_frames_opted_in());
}

/// A `session_detach` ends a view, which the idle display release counts as
/// use, so a chat left between two scans waits out the whole idle time.
#[tokio::test]
async fn a_session_detach_restarts_the_idle_clock() {
    let ctx = AppCtx::test_ctx();
    let chat_id = crate::chat_viewers::tests::chat_with_a_cell(&ctx).await;
    let (_id, connection, _rx) = ctx.chat.facade_hub.register("claude".to_string());
    connection.mark_negotiated();
    ctx.chat.facade_hub.attach(&connection, &chat_id);
    connection.activate(&chat_id);
    ctx.chat.chat_manager.set_last_used_at_for_test(&chat_id, 1);

    let detach = json!({
        "jsonrpc": "2.0",
        "method": "_mainframe.dev/session_detach",
        "params": { "sessionId": chat_id },
    });
    handle_inbound(&detach.to_string(), &daemon(), &ctx, &connection).await;

    assert!(!connection.is_attached(&chat_id));
    assert!(
        !connection.is_active(&chat_id),
        "a detached session is inactive"
    );
    assert!(ctx.chat.chat_manager.last_used_at(&chat_id).unwrap() > 1);
}
