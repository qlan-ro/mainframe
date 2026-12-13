//! Per-frame ACP facade dispatch: a pure function from one WS text frame to the
//! reply (if any) to write back. Parameterized on `DaemonInfo` and a
//! [`PromptPort`] rather than reading any daemon state directly, so this stays
//! unit-testable without a socket — `mainframe-server`'s `acp_ws` module is the
//! axum shell that owns the socket loop, peels off the stateful methods
//! (`session/resume`, gate-answer responses), and routes every remaining frame
//! through [`dispatch_with_prompt`].

use mainframe_types::acp::jsonrpc::{
    JsonRpcErrorObject, JsonRpcOutcome, JsonRpcRequest, JsonRpcResponse, error_codes,
};

use crate::prompt::{self, PromptPort};
use crate::rpc::{self, InboundFrame};

/// The daemon identity, heartbeat cadence and scratch root threaded in from
/// `AppCtx` — the only state `initialize`'s response needs. `Clone` so a
/// spawned prompt task can own its copy.
#[derive(Clone)]
pub struct DaemonInfo {
    pub version: String,
    pub heartbeat_interval_ms: u64,
    /// Where non-project chats get their directories; advertised so a
    /// Mainframe-aware client can create one through `session/new`.
    pub scratch_root: Option<String>,
}

/// What one dispatched frame produced: the JSON to write back (if any), and
/// whether the frame completed the handshake. Only the dispatcher knows an
/// `initialize` succeeded, so the socket shell reads it from here instead of
/// re-parsing the reply it is about to send.
pub struct DispatchOutcome {
    pub reply: Option<String>,
    pub negotiated: bool,
}

impl DispatchOutcome {
    /// A frame that gets no reply: a notification, or a response to one of
    /// the daemon's own requests.
    fn silent() -> Self {
        Self {
            reply: None,
            negotiated: false,
        }
    }

    fn answered(wire: String) -> Self {
        Self {
            reply: Some(wire),
            negotiated: false,
        }
    }
}

/// Handle one inbound WS text frame, with `session/prompt`/`session/cancel`
/// routed through a [`PromptPort`]: parse, then [`dispatch_with_prompt`].
/// `Some` is the JSON to write back; notifications and
/// daemon-initiated-request responses never get one, per JSON-RPC 2.0. The
/// socket shell parses frames itself, so only tests drive whole frames.
#[cfg(test)]
pub(crate) async fn handle_frame_with_prompt(
    text: &str,
    daemon: &DaemonInfo,
    port: &dyn PromptPort,
    negotiated: bool,
) -> Option<String> {
    match rpc::parse_frame(text) {
        Ok(frame) => {
            dispatch_with_prompt(frame, daemon, port, negotiated)
                .await
                .reply
        }
        Err(error) => Some(to_wire(&rpc::error_response(None, error))),
    }
}

/// Dispatch one already-classified frame. The live socket loop
/// (`mainframe-server`'s `acp_ws`) peels off `session/resume` and gate-answer
/// responses before falling through to this dispatcher, so it parses each
/// frame once.
///
/// `negotiated` gates every method but `initialize`: until a handshake
/// succeeds, every other request gets `-32600` and notifications are ignored.
pub async fn dispatch_with_prompt(
    frame: InboundFrame,
    daemon: &DaemonInfo,
    port: &dyn PromptPort,
    negotiated: bool,
) -> DispatchOutcome {
    if !negotiated && !is_initialize(&frame) {
        return DispatchOutcome {
            reply: refuse_before_initialize(&frame),
            negotiated: false,
        };
    }
    match frame {
        InboundFrame::Request(request) if request.method == "session/prompt" => {
            DispatchOutcome::answered(to_wire(&prompt::dispatch_prompt(request, port).await))
        }
        InboundFrame::Notification(note) if note.method == "session/cancel" => {
            prompt::dispatch_cancel(note.params, port).await;
            DispatchOutcome::silent()
        }
        InboundFrame::Request(request) => {
            let completes_handshake = request.method == "initialize";
            let response = dispatch_request(request, daemon);
            let succeeded = matches!(response.outcome, JsonRpcOutcome::Result { .. });
            DispatchOutcome {
                reply: Some(to_wire(&response)),
                negotiated: completes_handshake && succeeded,
            }
        }
        InboundFrame::Notification(_) | InboundFrame::Response(_) => DispatchOutcome::silent(),
    }
}

fn is_initialize(frame: &InboundFrame) -> bool {
    matches!(frame, InboundFrame::Request(request) if request.method == "initialize")
}

/// A notification gets no reply either way (JSON-RPC 2.0); a request gets
/// the structured refusal, correlated to its own id.
fn refuse_before_initialize(frame: &InboundFrame) -> Option<String> {
    match frame {
        InboundFrame::Request(request) => Some(to_wire(&rpc::error_response(
            request.id.clone(),
            initialize_required(),
        ))),
        InboundFrame::Notification(_) | InboundFrame::Response(_) => None,
    }
}

/// The refusal every request but `initialize` gets before the handshake
/// completes.
pub fn initialize_required() -> JsonRpcErrorObject {
    JsonRpcErrorObject {
        code: error_codes::INVALID_REQUEST,
        message: "initialize required".into(),
        data: None,
    }
}

/// The refusal a repeated `initialize` gets once any other request arrived.
pub fn initialize_too_late() -> JsonRpcErrorObject {
    JsonRpcErrorObject {
        code: error_codes::INVALID_REQUEST,
        message: "initialize must precede every other request".into(),
        data: None,
    }
}

fn dispatch_request(request: JsonRpcRequest, daemon: &DaemonInfo) -> JsonRpcResponse {
    match request.method.as_str() {
        "initialize" => crate::initialize::handle(request.id, request.params, daemon),
        other => rpc::error_response(request.id, rpc::method_not_found(other)),
    }
}

fn to_wire(response: &JsonRpcResponse) -> String {
    serde_json::to_string(response).unwrap_or_else(|_| {
        r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32603,"message":"internal error"}}"#.into()
    })
}

#[cfg(test)]
#[path = "connection_tests.rs"]
mod tests;
