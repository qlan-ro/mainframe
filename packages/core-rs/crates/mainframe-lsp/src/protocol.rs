//! The few JSON-RPC shapes the proxy reads: the editor's handshake, document
//! notifications and replies, the server's requests and responses, and the
//! fallback answer to a server request no editor will answer.

use serde::Deserialize;
use serde_json::{Value, json};

/// What the proxy needs to know about one editor message.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum EditorMessage {
    Initialize {
        id: Value,
    },
    Initialized,
    DidOpen {
        uri: String,
    },
    DidClose {
        uri: String,
    },
    /// The editor's answer to a server request.
    Response {
        id: Value,
    },
    Other,
}

/// What the proxy needs to know about one server message.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ServerMessage {
    Request { id: Value },
    Response { id: Value },
    Other,
}

#[derive(Deserialize)]
struct Envelope {
    method: Option<String>,
    id: Option<Value>,
}

#[derive(Deserialize)]
struct DocumentNotification {
    params: DocumentParams,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DocumentParams {
    text_document: DocumentId,
}

#[derive(Deserialize)]
struct DocumentId {
    uri: String,
}

/// Reads only `method` and `id`: parameters and results are skipped rather
/// than allocated, so a large `didOpen` text or diagnostics list costs a scan.
fn envelope(message: &str) -> Option<Envelope> {
    serde_json::from_str::<Envelope>(message).ok()
}

pub(crate) fn classify_server(message: &str) -> ServerMessage {
    match envelope(message) {
        Some(Envelope {
            method: Some(_),
            id: Some(id),
        }) => ServerMessage::Request { id },
        Some(Envelope {
            method: None,
            id: Some(id),
        }) => ServerMessage::Response { id },
        _ => ServerMessage::Other,
    }
}

pub(crate) fn classify_editor(message: &str) -> EditorMessage {
    let Some(envelope) = envelope(message) else {
        return EditorMessage::Other;
    };
    let document_uri = || {
        serde_json::from_str::<DocumentNotification>(message)
            .ok()
            .map(|notification| notification.params.text_document.uri)
    };
    match (envelope.method.as_deref(), envelope.id) {
        (Some("initialize"), Some(id)) => EditorMessage::Initialize { id },
        (Some("initialized"), None) => EditorMessage::Initialized,
        (Some("textDocument/didOpen"), None) => {
            document_uri().map_or(EditorMessage::Other, |uri| EditorMessage::DidOpen { uri })
        }
        (Some("textDocument/didClose"), None) => {
            document_uri().map_or(EditorMessage::Other, |uri| EditorMessage::DidClose { uri })
        }
        (None, Some(id)) => EditorMessage::Response { id },
        _ => EditorMessage::Other,
    }
}

/// The successful result of a response, `None` for an error response.
pub(crate) fn response_result(message: &Value) -> Option<&Value> {
    if message.get("error").is_some() {
        return None;
    }
    message.get("result")
}

pub(crate) fn result_reply(id: &Value, result: &Value) -> String {
    json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string()
}

pub(crate) fn error_reply(id: &Value, message: &str) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": REQUEST_FAILED, "message": message }
    })
    .to_string()
}

pub(crate) fn did_close(uri: &str) -> String {
    json!({
        "jsonrpc": "2.0",
        "method": "textDocument/didClose",
        "params": { "textDocument": { "uri": uri } }
    })
    .to_string()
}

/// JSON-RPC's `RequestFailed`.
const REQUEST_FAILED: i64 = -32803;

/// The answer to a server request when no editor will give one, or `None`
/// for any other message. Methods whose result may be `null` get `null`, and
/// `workspace/configuration` one `null` per item ("no setting"), so the
/// server carries on with its defaults; anything else gets an error.
pub(crate) fn fallback_reply(message: &Value) -> Option<String> {
    let method = message.get("method")?.as_str()?;
    let id = message.get("id").filter(|id| !id.is_null())?;
    let success =
        |result: Value| json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string();
    Some(match method {
        "workspace/configuration" => {
            let items = message
                .pointer("/params/items")
                .and_then(Value::as_array)
                .map_or(0, Vec::len);
            success(Value::Array(vec![Value::Null; items]))
        }
        "client/registerCapability"
        | "client/unregisterCapability"
        | "window/workDoneProgress/create"
        | "window/showMessageRequest" => success(Value::Null),
        refresh if refresh.starts_with("workspace/") && refresh.ends_with("/refresh") => {
            success(Value::Null)
        }
        _ => error_reply(id, "No editor is attached"),
    })
}

#[cfg(test)]
#[path = "protocol_tests.rs"]
mod tests;
