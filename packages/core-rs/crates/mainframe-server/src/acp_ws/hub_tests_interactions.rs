//! A question reaches each connection in the form it can render, and an open
//! gate reports the running turn as `requires_action` until the chat layer
//! says the turn goes on.

use mainframe_acp::{ClientOptions, GateKind};
use serde_json::json;

use super::*;

const STARTED_AT: i64 = 1_700_000_042_000;

fn question(request_id: &str) -> ControlRequest {
    ControlRequest {
        tool_name: "AskUserQuestion".to_string(),
        input: [(
            "questions".to_string(),
            json!([{"question": "Which?", "options": [{"label": "A"}, {"label": "B"}]}]),
        )]
        .into(),
        ..control_request(request_id)
    }
}

fn event(kind: &str, request_id: &str) -> ChatSurfaceEvent {
    let chat_id = "chat-1".to_string();
    match kind {
        "started" => ChatSurfaceEvent::TurnStarted {
            chat_id,
            started_at_ms: Some(STARTED_AT),
        },
        "raised" => ChatSurfaceEvent::GateRaised {
            chat_id,
            request: control_request(request_id),
            background: false,
        },
        "resolved" => ChatSurfaceEvent::GateResolved {
            chat_id,
            request_id: request_id.to_string(),
        },
        "resumed" => ChatSurfaceEvent::ForegroundResumed { chat_id },
        _ => ChatSurfaceEvent::TurnFinished {
            chat_id,
            stop_reason: mainframe_chat::chat_surface::TurnStopReason::Cancelled,
        },
    }
}

#[tokio::test]
async fn a_question_reaches_each_connection_in_the_form_it_renders() {
    let hub = hub();
    let (_a, forms, mut rx_forms) = hub.register("mock-cli".to_string());
    forms.negotiate(ClientOptions {
        elicitation_form: true,
        ..ClientOptions::default()
    });
    let (_b, plain, mut rx_plain) = hub.register("mock-cli".to_string());
    hub.attach(&forms, "chat-1");
    hub.attach(&plain, "chat-1");

    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".to_string(),
        request: question("req-q"),
        background: false,
    });

    let form = &drain(&mut rx_forms)[0];
    assert_eq!(
        (form["method"].clone(), form["id"].clone()),
        (json!("elicitation/create"), json!("gate-req-q"))
    );
    assert_eq!(form["params"]["mode"], json!("form"));
    let permission = &drain(&mut rx_plain)[0];
    assert_eq!(permission["method"], json!("session/request_permission"));
    let offered: Vec<_> = permission["params"]["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|option| option["name"].clone())
        .collect();
    assert_eq!(offered, vec![json!("A"), json!("B"), json!("Skip")]);
    let kinds = (
        forms.peek_gate("gate-req-q").unwrap().kind,
        plain.peek_gate("gate-req-q").unwrap().kind,
    );
    assert_eq!(kinds, (GateKind::Form, GateKind::Permission));
}

/// Opening a second gate, or resolving one of several, changes nothing; a
/// re-announced start keeps the block; settling without the chat layer's
/// resume (a Stop) goes straight to `idle`.
#[tokio::test]
async fn an_open_gate_holds_the_running_turn_in_requires_action() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    hub.attach(&conn, "chat-1");
    let states = |rx: &mut mpsc::UnboundedReceiver<String>| -> Vec<Value> {
        drain(rx)
            .into_iter()
            .filter(|f| f["params"]["update"]["sessionUpdate"] == json!("state_update"))
            .map(|f| f["params"]["update"]["state"].clone())
            .collect()
    };

    let mut seen = Vec::new();
    for (kind, request_id) in [
        ("started", ""),
        ("raised", "req-1"),
        ("raised", "req-2"),
        ("resolved", "req-1"),
        ("started", ""),
        ("resolved", "req-2"),
        ("resumed", ""),
        ("raised", "req-3"),
        ("resolved", "req-3"),
        ("finished", ""),
    ] {
        hub.on_chat_surface_event(event(kind, request_id));
        seen.push((kind, states(&mut rx)));
    }
    let expected: Vec<(&str, Vec<Value>)> = vec![
        ("started", vec![json!("running")]),
        ("raised", vec![json!("requires_action")]),
        ("raised", vec![]),
        ("resolved", vec![]),
        ("started", vec![json!("requires_action")]),
        ("resolved", vec![]),
        ("resumed", vec![json!("running")]),
        ("raised", vec![json!("requires_action")]),
        ("resolved", vec![]),
        ("finished", vec![json!("idle")]),
    ];
    assert_eq!(seen, expected);
}

#[tokio::test]
async fn requires_action_carries_the_turns_own_start() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    hub.attach(&conn, "chat-1");
    hub.on_chat_surface_event(event("started", ""));
    drain(&mut rx);

    hub.on_chat_surface_event(event("raised", "req-1"));

    let blocked = drain(&mut rx)
        .into_iter()
        .find(|f| f["params"]["update"]["state"] == json!("requires_action"))
        .expect("requires_action is sent");
    assert_eq!(
        blocked["params"]["update"]["_meta"],
        json!({ "_mainframe.dev": { "startedAtMs": STARTED_AT } })
    );
}
