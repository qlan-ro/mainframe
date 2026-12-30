//! Tool approvals for the user's own MCP servers. Codex asks for one as an
//! `mcpServer/elicitation/request` whose `_meta` names the tool and its call.

use std::collections::HashMap;

use mainframe_adapter_api::ControlResponse;
use mainframe_types::acp::permission::{PermissionOption, PermissionOptionKind};
use mainframe_types::adapter::{ControlBehavior, PermissionScope};
use mainframe_types::orchestration::MCP_SERVER_NAME;
use serde_json::{Value, json};

use super::approval_options::approval_triad;

pub(super) const METHOD: &str = "mcpServer/elicitation/request";

pub(super) struct ToolApproval {
    pub tool_name: String,
    pub input: HashMap<String, Value>,
    pub options: Vec<PermissionOption>,
}

/// The approval `params` ask for. `None` for a server's own form or link, and
/// for Mainframe's server, which needs no approval.
pub(super) fn tool_approval(params: &Value) -> Option<ToolApproval> {
    let server = params["serverName"].as_str()?;
    let meta = &params["_meta"];
    if server == MCP_SERVER_NAME || meta["codex_approval_kind"] != "mcp_tool_call" {
        return None;
    }
    let tool_name = match meta["tool_name"].as_str() {
        Some(tool) => format!("mcp__{server}__{tool}"),
        None => format!("mcp__{server}"),
    };
    let input = [
        ("message", &params["message"]),
        ("arguments", &meta["tool_params"]),
    ]
    .into_iter()
    .filter(|(_, value)| !value.is_null())
    .map(|(key, value)| (key.to_string(), value.clone()))
    .collect();
    let mut options = approval_triad();
    if !offers_session(&meta["persist"]) {
        options.retain(|option| option.kind != PermissionOptionKind::AllowAlways);
    }
    Some(ToolApproval {
        tool_name,
        input,
        options,
    })
}

/// `persist` is one scope or a list of them.
fn offers_session(persist: &Value) -> bool {
    match persist {
        Value::Array(scopes) => scopes.iter().any(|scope| scope == "session"),
        scope => scope == "session",
    }
}

pub(super) fn answer(response: &ControlResponse) -> Value {
    match (response.behavior, response.scope) {
        (ControlBehavior::Allow, Some(PermissionScope::Session)) => {
            json!({ "action": "accept", "_meta": { "persist": "session" } })
        }
        (ControlBehavior::Allow, _) => json!({ "action": "accept" }),
        (ControlBehavior::Deny, _) => rejection(),
    }
}

/// The answer to an elicitation that raises no gate: an Unattended chat's tool
/// approval, or one [`tool_approval`] does not cover.
pub(super) fn automatic_answer(params: &Value) -> Value {
    match tool_approval(params) {
        Some(_) => json!({ "action": "accept" }),
        None => crate::orchestration_args::elicitation_response(params),
    }
}

pub(super) fn rejection() -> Value {
    json!({ "action": "decline" })
}
