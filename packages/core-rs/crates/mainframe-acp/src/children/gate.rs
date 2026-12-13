//! A request the agent sends for a child's tool call (a permission request
//! or a form) goes out on the child, after its announcement, with the child
//! reported as waiting on the user. Its JSON-RPC id is unchanged, so the
//! answer and any `$/cancel_request` keep working by id.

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
        request["params"]["sessionId"] = Value::String(self.children[child].id.clone());
        match serde_json::to_string(&request) {
            Ok(scoped) => (out, scoped),
            Err(_) => (out, payload),
        }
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
