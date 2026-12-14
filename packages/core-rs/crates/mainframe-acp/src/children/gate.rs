//! A request the agent sends for a child's tool call (a permission request
//! or a form) goes out on the child, after its announcement, with the child
//! reported as waiting on the user until no request of its own is open. Its
//! JSON-RPC id is unchanged, so the answer and any `$/cancel_request` keep
//! working by id.

use mainframe_types::acp::update::SessionState;
use serde_json::Value;

use super::ChildProjection;
use super::frame::ScopedUpdate;

const CHILD_REQUESTS: [&str; 2] = [
    "\"method\":\"session/request_permission\"",
    "\"method\":\"elicitation/create\"",
];

impl ChildProjection {
    /// The frames to send for one serialized request: the child updates it
    /// depends on, then the request, moved to the child that owns its tool
    /// call. Any other frame passes through unchanged.
    pub fn scope_request(&mut self, payload: String) -> (Vec<ScopedUpdate>, String) {
        if self.items.is_empty() || !CHILD_REQUESTS.iter().any(|method| payload.contains(method)) {
            return (Vec::new(), payload);
        }
        let Ok(mut request) = serde_json::from_str::<Value>(&payload) else {
            return (Vec::new(), payload);
        };
        let Some(child) = tool_call_of(&request)
            .and_then(|id| self.items.get(id))
            .copied()
        else {
            return (Vec::new(), payload);
        };
        let mut out = Vec::new();
        self.announce(child, &mut out);
        self.on_request(child, &mut out);
        if let Some(id) = request["id"].as_str() {
            self.open.insert(id.to_string(), child);
        }
        request["params"]["sessionId"] = Value::String(self.children[child].id.clone());
        match serde_json::to_string(&request) {
            Ok(scoped) => (out, scoped),
            Err(_) => (out, payload),
        }
    }
}

impl ChildProjection {
    /// The request `rpc_id` was answered or withdrawn: a child that waits on
    /// no other request goes on with its work.
    pub fn on_settled(&mut self, rpc_id: &str) -> Vec<ScopedUpdate> {
        let mut out = Vec::new();
        let Some(child) = self.open.remove(rpc_id) else {
            return out;
        };
        let waits = self.open.values().any(|&other| other == child);
        let blocked = matches!(
            self.children[child].reported,
            Some(SessionState::RequiresAction(_))
        );
        if blocked && !waits {
            let state = self.live_state(child);
            self.transition(child, state, &mut out);
        }
        out
    }
}

/// The tool call a permission request's subject or a form names.
fn tool_call_of(request: &Value) -> Option<&str> {
    let params = request.get("params")?;
    params
        .pointer("/subject/toolCall/toolCallId")
        .or_else(|| params.get("toolCallId"))?
        .as_str()
}
