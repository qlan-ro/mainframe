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

/// Never changes what an approval runs. Whoever decides is shown every other field, known or not.
const CHANGES_NOTHING: [&str; 7] = [
    "threadId",
    "turnId",
    "startedAtMs",
    "commandActions",
    "availableDecisions",
    "proposedExecpolicyAmendment",
    "proposedNetworkPolicyAmendments",
];

pub(super) fn command_request(params: &Value) -> CommandRequest {
    let terminal = params.get("kind").and_then(Value::as_str) == Some("writeStdin");
    let tool_use_id = terminal
        .then(|| params.get("approvalId"))
        .flatten()
        .and_then(Value::as_str)
        .or_else(|| params.get("itemId").and_then(Value::as_str))
        .unwrap_or_default()
        .to_string();
    let harmless = |key: &str, value: &Value| match key {
        "kind" => value == "command",
        "itemId" | "approvalId" => !terminal,
        _ => CHANGES_NOTHING.contains(&key),
    };
    let mut input: HashMap<String, Value> = params
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, value)| !value.is_null() && !harmless(key, value))
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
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
