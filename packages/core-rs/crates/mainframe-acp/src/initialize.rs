//! `initialize`: protocol version negotiation and the capability
//! advertisement (ACP v2 Initialization).

use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, SessionCapabilitiesMeta};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcResponse, RequestId, error_codes};
use mainframe_types::acp::session::{
    Implementation, InitializeRequest, InitializeResponse, PINNED_PROTOCOL_VERSION, ProtocolVersion,
};
use serde_json::{Map, Value, json};

use crate::capabilities::mainframe_capabilities;
use crate::client_options::ClientOptions;
use crate::connection::DaemonInfo;
use crate::prompt::prompt_capabilities;
use crate::rpc;

/// The version is read before anything else, so a malformed one is
/// `-32602` and one below every supported version is `-32022`, whatever the
/// rest of the request holds.
pub(crate) fn handle(
    id: Option<RequestId>,
    params: Option<Value>,
    daemon: &DaemonInfo,
) -> JsonRpcResponse {
    let Some(params) = params else {
        return rpc::error_response(id, rpc::invalid_params("initialize requires params"));
    };
    let requested = match requested_version(&params) {
        Ok(version) => version,
        Err(reason) => return rpc::error_response(id, rpc::invalid_params(reason)),
    };
    if requested < PINNED_PROTOCOL_VERSION {
        return rpc::error_response(id, unsupported_protocol_version(requested));
    }
    // A request written for a newer version keeps only what parses under ours.
    if requested == PINNED_PROTOCOL_VERSION
        && let Err(err) = serde_json::from_value::<InitializeRequest>(params.clone())
    {
        return rpc::error_response(id, rpc::invalid_params(&err.to_string()));
    }
    let options = ClientOptions::from_initialize(&params);
    let response = InitializeResponse {
        protocol_version: PINNED_PROTOCOL_VERSION,
        info: Implementation {
            name: "mainframe-daemon".into(),
            title: None,
            version: daemon.version.clone(),
        },
        capabilities: Some(agent_capabilities(daemon, options)),
        auth_methods: None,
        meta: None,
    };
    let result = serde_json::to_value(response).unwrap_or(Value::Null);
    rpc::success_response(id, result)
}

fn requested_version(params: &Value) -> Result<ProtocolVersion, &'static str> {
    let version = params
        .get("protocolVersion")
        .ok_or("protocolVersion is required")?;
    version
        .as_u64()
        .and_then(|version| ProtocolVersion::try_from(version).ok())
        .ok_or("protocolVersion must be an integer from 0 to 65535")
}

/// `session` advertises the seven baseline session methods, `set_title`,
/// `delete` and the prompt content Mainframe accepts; Mainframe's own
/// features ride `_meta["_mainframe.dev"]` on the object they extend.
fn agent_capabilities(daemon: &DaemonInfo, options: ClientOptions) -> Value {
    let mut session = Map::new();
    session.insert("title".into(), json!({}));
    session.insert("delete".into(), json!({}));
    session.insert("prompt".into(), prompt_capabilities());
    if let Some(scratch_root) = &daemon.scratch_root {
        let meta = SessionCapabilitiesMeta {
            scratch_root: Some(scratch_root.clone()),
        };
        session.insert("_meta".into(), json!({ MAINFRAME_META_NAMESPACE: meta }));
    }
    let extensions = mainframe_types::acp::extensions::MainframeCapabilities {
        turn_rows: options.turn_rows.then_some(true),
        ..mainframe_capabilities(daemon.heartbeat_interval_ms)
    };
    json!({
        "session": session,
        "_meta": { MAINFRAME_META_NAMESPACE: extensions },
    })
}

fn unsupported_protocol_version(requested: ProtocolVersion) -> JsonRpcErrorObject {
    JsonRpcErrorObject {
        code: error_codes::UNSUPPORTED_PROTOCOL_VERSION,
        message: "Unsupported protocol version".into(),
        data: Some(json!({ "requested": requested, "supported": [PINNED_PROTOCOL_VERSION] })),
    }
}

#[cfg(test)]
#[path = "initialize_tests.rs"]
mod tests;
