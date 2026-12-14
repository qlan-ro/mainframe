//! Gate-lifecycle cases for `FacadeHub` — raise, resolve, the withdrawal
//! sent to every other holder, and chat-teardown bookkeeping.

use serde_json::json;

use super::*;

#[tokio::test]
async fn a_raised_gate_is_delivered_to_attached_connections_and_correlatable() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    hub.attach(&conn, "chat-1");

    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".to_string(),
        request: control_request("req-9"),
        background: false,
    });

    let frames = drain(&mut rx);
    assert_eq!(frames.len(), 1);
    assert_eq!(frames[0]["method"], json!("session/request_permission"));
    assert_eq!(frames[0]["id"], json!("gate-req-9"));
    assert!(conn.peek_gate("gate-req-9").is_some());

    // Resolution (from any surface) drops the pending entry everywhere.
    hub.on_chat_surface_event(ChatSurfaceEvent::GateResolved {
        chat_id: "chat-1".to_string(),
        request_id: "req-9".to_string(),
    });
    assert!(conn.peek_gate("gate-req-9").is_none());
    assert_eq!(
        hub.claim_gate("chat-1", "req-9"),
        AnswerOutcome::AlreadyResolved,
        "a late answer to the resolved gate must not apply"
    );
}

#[tokio::test]
async fn gate_resolution_is_pushed_to_holders_but_not_to_the_answerer() {
    let hub = hub();
    let (_id_a, conn_a, mut rx_a) = hub.register("mock-cli".to_string());
    let (_id_b, conn_b, mut rx_b) = hub.register("mock-cli".to_string());
    conn_b.mark_notifications_opted_in();
    hub.attach(&conn_a, "chat-1");
    hub.attach(&conn_b, "chat-1");
    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".to_string(),
        request: control_request("req-1"),
        background: false,
    });
    drain(&mut rx_a);
    drain(&mut rx_b);

    // The answer path removes its own pending entry before the resolution
    // event fires (dispatch.rs) — mirror that for connection A.
    conn_a.remove_gate("gate-req-1");
    hub.on_chat_surface_event(ChatSurfaceEvent::GateResolved {
        chat_id: "chat-1".to_string(),
        request_id: "req-1".to_string(),
    });

    assert!(
        drain(&mut rx_a).is_empty(),
        "the answerer already knows — no push"
    );
    assert_eq!(
        drain(&mut rx_b),
        vec![json!({
            "jsonrpc": "2.0", "method": "$/cancel_request",
            "params": { "requestId": "gate-req-1" }
        })],
        "even a client with every Mainframe notification gets the standard withdrawal"
    );
    assert!(conn_b.peek_gate("gate-req-1").is_none());
}

/// A gate resolved on another surface is withdrawn from every holder.
#[tokio::test]
async fn a_legacy_surface_resolution_is_pushed_to_every_holder() {
    let hub = hub();
    let (_id_a, opted_in, mut rx_a) = hub.register("mock-cli".to_string());
    opted_in.mark_notifications_opted_in();
    let (_id_b, plain, mut rx_b) = hub.register("mock-cli".to_string());
    hub.attach(&opted_in, "chat-1");
    hub.attach(&plain, "chat-1");
    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".to_string(),
        request: control_request("req-2"),
        background: false,
    });
    drain(&mut rx_a);
    drain(&mut rx_b);

    // A legacy-dialect answer raises GateResolved with no facade claim: every
    // facade connection still holds the gate and every one gets the push.
    hub.on_chat_surface_event(ChatSurfaceEvent::GateResolved {
        chat_id: "chat-1".to_string(),
        request_id: "req-2".to_string(),
    });

    let withdrawal = json!({
        "jsonrpc": "2.0", "method": "$/cancel_request",
        "params": { "requestId": "gate-req-2" }
    });
    assert_eq!(drain(&mut rx_a), vec![withdrawal.clone()]);
    assert_eq!(drain(&mut rx_b), vec![withdrawal]);
    assert!(opted_in.peek_gate("gate-req-2").is_none());
    assert!(plain.peek_gate("gate-req-2").is_none());
}

#[tokio::test]
async fn chat_ended_drops_gate_bookkeeping_and_per_connection_session_state() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    hub.attach(&conn, "chat-1");
    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".to_string(),
        request: control_request("req-3"),
        background: false,
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::GateResolved {
        chat_id: "chat-1".to_string(),
        request_id: "req-3".to_string(),
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".to_string(),
        request: control_request("req-4"),
        background: false,
    });
    drain(&mut rx);
    assert_eq!(
        hub.claim_gate("chat-1", "req-3"),
        AnswerOutcome::AlreadyResolved
    );

    hub.on_chat_surface_event(ChatSurfaceEvent::ChatEnded {
        chat_id: "chat-1".to_string(),
    });

    assert!(!conn.is_attached("chat-1"), "session state dropped");
    assert!(
        conn.peek_gate("gate-req-4").is_none(),
        "undelivered pending gate dropped"
    );
    assert_eq!(
        drain(&mut rx),
        vec![json!({
            "jsonrpc": "2.0", "method": "$/cancel_request",
            "params": { "requestId": "gate-req-4" }
        })],
        "the client is told the request it holds is gone"
    );
    assert_eq!(
        hub.claim_gate("chat-1", "req-3"),
        AnswerOutcome::Apply,
        "resolved-id memory dropped with the chat"
    );
}

/// Registration and delivery run against one snapshot of the attached
/// connections, so every connection that receives the request also holds it
/// pending — a request with no pending entry would have its answer silently
/// discarded. The window itself (a connection attaching between two passes)
/// is not reachable from a single-threaded test; what is pinned here is the
/// invariant that closes it, on both sides of the raise.
#[tokio::test]
async fn every_connection_that_receives_a_gate_also_holds_it_pending() {
    let hub = hub();
    let (_id_a, conn_a, mut rx_a) = hub.register("mock-cli".to_string());
    let (_id_b, conn_b, mut rx_b) = hub.register("mock-cli".to_string());
    hub.attach(&conn_a, "chat-1");
    hub.attach(&conn_b, "chat-1");

    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".to_string(),
        request: control_request("req-4"),
        background: false,
    });

    for (frames, conn) in [(drain(&mut rx_a), &conn_a), (drain(&mut rx_b), &conn_b)] {
        assert_eq!(frames.len(), 1, "both attached connections got it");
        assert_eq!(frames[0]["method"], json!("session/request_permission"));
        assert!(
            conn.peek_gate("gate-req-4").is_some(),
            "a delivered gate is always answerable"
        );
    }

    // A connection attaching after the raise gets neither half.
    let (_id_c, conn_c, mut rx_c) = hub.register("mock-cli".to_string());
    hub.attach(&conn_c, "chat-1");
    assert!(drain(&mut rx_c).is_empty());
    assert!(conn_c.peek_gate("gate-req-4").is_none());
}

/// The agent withdraws a gate while its raise still waits in the throttle
/// window. The withdrawal goes out at once, so a raise sent after it would
/// leave the client a request nothing can answer: it never goes out.
#[tokio::test]
async fn a_raise_withdrawn_before_its_window_flushes_never_reaches_the_client() {
    let hub = FacadeHub::new(60_000);
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    hub.attach(&conn, "chat-1");
    hub.on_chat_surface_event(revision("chat-1", "Hello"));
    assert!(
        !drain(&mut rx).is_empty(),
        "the first frame opens the window"
    );

    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".to_string(),
        request: control_request("req-5"),
        background: false,
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::GateResolved {
        chat_id: "chat-1".to_string(),
        request_id: "req-5".to_string(),
    });
    hub.flush_connection(&conn);

    let frames = drain(&mut rx);
    assert!(
        !frames
            .iter()
            .any(|f| f["method"] == json!("session/request_permission")),
        "{frames:?}"
    );
}
