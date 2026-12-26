use std::collections::HashMap;

use mainframe_adapter_api::ControlResponse;
use mainframe_types::acp::permission::{PermissionOption, PermissionOptionKind};
use mainframe_types::adapter::{ControlBehavior, PermissionScope};
use serde_json::Value;

use crate::jsonrpc::JsonRpcError;

pub(super) fn options(params: &Value) -> Vec<PermissionOption> {
    let available = params.get("availableDecisions").and_then(Value::as_array);
    let decisions: Vec<&str> = available
        .map(|values| values.iter().filter_map(Value::as_str).collect())
        .unwrap_or_else(|| vec!["accept", "cancel"]);
    decisions
        .into_iter()
        .filter_map(|decision| {
            let (name, kind) = match decision {
                "accept" => ("Send input", PermissionOptionKind::AllowOnce),
                "cancel" => ("Cancel turn", PermissionOptionKind::RejectOnce),
                _ => return None,
            };
            Some(PermissionOption {
                option_id: decision.to_string(),
                name: name.to_string(),
                kind,
                meta: None,
            })
        })
        .collect()
}

pub(super) fn decision(
    available: &[String],
    response: &ControlResponse,
) -> Result<&'static str, JsonRpcError> {
    let decision = match (response.behavior, response.scope) {
        (ControlBehavior::Allow, Some(PermissionScope::Session)) => "acceptForSession",
        (ControlBehavior::Allow, _) => "accept",
        (ControlBehavior::Deny, _) => "cancel",
    };
    if available.iter().any(|allowed| allowed == decision) {
        Ok(decision)
    } else {
        Err(JsonRpcError(
            "Codex did not offer this terminal input decision".to_string(),
        ))
    }
}

pub(super) struct CommandRequest {
    pub tool_name: &'static str,
    pub tool_use_id: String,
    pub input: HashMap<String, Value>,
    pub options: Vec<PermissionOption>,
    pub terminal_decisions: Option<Vec<String>>,
}

/// A managed-network request has no command; this names its host in Codex's own style.
fn network_command(params: &Value) -> Option<String> {
    let context = &params["networkApprovalContext"];
    let (protocol, host) = (context["protocol"].as_str()?, context["host"].as_str()?);
    Some(format!("network-access {protocol}://{host}"))
}

pub(super) fn command_request(params: &Value) -> CommandRequest {
    let terminal = params.get("kind").and_then(Value::as_str) == Some("writeStdin");
    let tool_use_id = terminal
        .then(|| params.get("approvalId"))
        .flatten()
        .and_then(Value::as_str)
        .or_else(|| params.get("itemId").and_then(Value::as_str))
        .unwrap_or_default()
        .to_string();
    let mut input = HashMap::new();
    // The last two widen what an approval grants, so whoever decides must see that they are there.
    let keys = [
        "command",
        "cwd",
        "reason",
        "additionalPermissions",
        "networkApprovalContext",
    ];
    for key in keys.into_iter().chain(
        ["kind", "itemId", "approvalId"]
            .into_iter()
            .filter(|_| terminal),
    ) {
        if let Some(value) = params.get(key).filter(|v| !v.is_null()) {
            input.insert(key.to_string(), value.clone());
        }
    }
    if let Some(command) = network_command(params) {
        input.insert("command".to_string(), Value::String(command));
    }
    let options = if terminal {
        options(params)
    } else {
        super::approval_options::approval_triad()
    };
    let terminal_decisions =
        terminal.then(|| options.iter().map(|o| o.option_id.clone()).collect());
    CommandRequest {
        tool_name: if terminal {
            "write_stdin"
        } else {
            "command_execution"
        },
        tool_use_id,
        input,
        options,
        terminal_decisions,
    }
}
