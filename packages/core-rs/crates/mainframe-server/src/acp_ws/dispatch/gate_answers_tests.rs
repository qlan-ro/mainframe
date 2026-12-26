#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::collections::HashMap;
use std::sync::Mutex;

use mainframe_chat::permission_handler::PermissionError;
use mainframe_types::acp::jsonrpc::JsonRpcErrorObject;
use mainframe_types::adapter::{ControlBehavior, ControlRequest, ControlResponse};
use serde_json::{Value, json};

use super::super::super::facade_conn::rpc_id_string;
use super::*;
use mainframe_adapter_api::AdapterError;

fn control_request(request_id: &str) -> ControlRequest {
    ControlRequest {
        request_id: request_id.to_string(),
        tool_name: "Bash".to_string(),
        tool_use_id: "toolu_01A".to_string(),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn reply(rpc_id: &str, result: Value) -> JsonRpcResponse {
    JsonRpcResponse {
        jsonrpc: "2.0".to_string(),
        id: Some(RequestId::String(rpc_id.to_string())),
        outcome: JsonRpcOutcome::Result { result },
    }
}

fn allow_once() -> Value {
    json!({ "outcome": { "outcome": "selected", "optionId": "allow-once" } })
}

/// A hub with one connection holding the gate for `req-1` on `chat-1`.
fn holding_a_gate() -> (FacadeHub, std::sync::Arc<FacadeConnection>, String) {
    let (hub, connection, rpc_id, _frames) = receiving_a_gate();
    (hub, connection, rpc_id)
}

fn receiving_a_gate() -> (
    FacadeHub,
    std::sync::Arc<FacadeConnection>,
    String,
    tokio::sync::mpsc::UnboundedReceiver<String>,
) {
    let hub = FacadeHub::new(100);
    let (_client_id, connection, frames) = hub.register("mock-cli".to_string());
    let request = control_request("req-1");
    connection.deliver_gate("chat-1", &request);
    (hub, connection, rpc_id_string(&request.request_id), frames)
}

/// Errs on its first call, then succeeds — a retried answer must reach it.
struct FlakyPort {
    calls: Mutex<Vec<ControlResponse>>,
    remaining_failures: Mutex<u32>,
}

impl FlakyPort {
    fn new(remaining_failures: u32) -> Self {
        Self {
            calls: Mutex::new(Vec::new()),
            remaining_failures: Mutex::new(remaining_failures),
        }
    }

    fn call_count(&self) -> usize {
        self.calls.lock().unwrap().len()
    }
}

impl GatePort for FlakyPort {
    fn respond_to_permission<'a>(
        &'a self,
        _chat_id: &'a str,
        response: ControlResponse,
    ) -> mainframe_types::BoxFuture<'a, Result<(), PermissionError>> {
        self.calls.lock().unwrap().push(response);
        Box::pin(async move {
            let mut remaining = self.remaining_failures.lock().unwrap();
            if *remaining > 0 {
                *remaining -= 1;
                Err(PermissionError::NoSession("c1".to_string()))
            } else {
                Ok(())
            }
        })
    }
}

#[tokio::test]
async fn a_failed_apply_leaves_the_gate_answerable() {
    let (hub, connection, rpc_id) = holding_a_gate();
    let ports = FlakyPort::new(1);

    handle_gate_answer(reply(&rpc_id, allow_once()), &hub, &ports, &connection).await;
    assert_eq!(ports.call_count(), 1);
    assert!(
        connection.peek_gate(&rpc_id).is_some(),
        "a failed apply must leave the gate answerable"
    );

    handle_gate_answer(reply(&rpc_id, allow_once()), &hub, &ports, &connection).await;
    assert_eq!(ports.call_count(), 2);
    assert!(
        connection.peek_gate(&rpc_id).is_none(),
        "a successful apply must clear the gate"
    );
}

/// A client drops the request it answered, so it is asked again.
#[tokio::test]
async fn an_answer_the_chat_refused_asks_the_client_again() {
    struct Refusing(fn() -> PermissionError);
    impl GatePort for Refusing {
        fn respond_to_permission<'a>(
            &'a self,
            _chat_id: &'a str,
            _response: ControlResponse,
        ) -> mainframe_types::BoxFuture<'a, Result<(), PermissionError>> {
            Box::pin(async { Err((self.0)()) })
        }
    }
    for refusal in [
        || PermissionError::BackgroundWork("Claude".to_string()),
        || PermissionError::ModeRefused(AdapterError::Unavailable("Update the agent.")),
    ] {
        let (hub, connection, rpc_id, mut frames) = receiving_a_gate();
        let asked = frames.try_recv().unwrap();
        let ports = Refusing(refusal);

        handle_gate_answer(reply(&rpc_id, allow_once()), &hub, &ports, &connection).await;
        assert_eq!(frames.try_recv().unwrap(), asked, "{}", refusal());

        let ports = FlakyPort::new(0);
        handle_gate_answer(reply(&rpc_id, allow_once()), &hub, &ports, &connection).await;
        assert_eq!(ports.call_count(), 1);
    }
}

/// Whatever approves nothing still answers the provider, once, with a deny:
/// a dismissal, an option never offered, an unreadable result or an error.
#[tokio::test]
async fn an_answer_that_approves_nothing_denies_the_gate_once() {
    let error = JsonRpcOutcome::Error {
        error: JsonRpcErrorObject {
            code: -32602,
            message: "bad params".to_string(),
            data: None,
        },
    };
    let selected =
        |option: &str| json!({ "outcome": { "outcome": "selected", "optionId": option } });
    for (case, outcome) in [
        (
            "dismissed",
            json!({ "outcome": { "outcome": "cancelled" } }),
        ),
        ("unknown option", selected("allow-everything")),
        (
            "unknown outcome",
            json!({ "outcome": { "outcome": "_later" } }),
        ),
        ("malformed", json!({ "choice": 1 })),
    ]
    .into_iter()
    .map(|(case, result)| (case, JsonRpcOutcome::Result { result }))
    .chain([("error", error)])
    {
        let (hub, connection, rpc_id) = holding_a_gate();
        let ports = FlakyPort::new(0);
        let mut response = reply(&rpc_id, Value::Null);
        response.outcome = outcome;
        handle_gate_answer(response.clone(), &hub, &ports, &connection).await;
        handle_gate_answer(response, &hub, &ports, &connection).await;

        let calls = ports.calls.lock().unwrap();
        let denies: Vec<_> = calls
            .iter()
            .map(|c| (c.request_id.as_str(), c.behavior))
            .collect();
        assert_eq!(denies, vec![("req-1", ControlBehavior::Deny)], "{case}");
        assert!(connection.peek_gate(&rpc_id).is_none(), "{case}");
    }
}
