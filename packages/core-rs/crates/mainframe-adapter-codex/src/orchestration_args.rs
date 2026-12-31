//! Gives a chat's `codex app-server` the Mainframe orchestration MCP server.
//!
//! Each chat runs its own app-server process, so process-scoped `-c` config
//! matches the credential's per-chat scope. The token reaches Codex only
//! through `bearer_token_env_var`, never argv. Pending live verification:
//! the three keys, whether streamable HTTP needs a feature
//! flag on the pinned version, and the elicitation request shape.

use mainframe_types::adapter::FILE_LINKS_PROMPT;
use mainframe_types::orchestration::{
    MCP_CLIENT_TIMEOUT_MS, MCP_SERVER_NAME, MCP_TOKEN_ENV, OrchestrationMcpLaunch,
};
use serde_json::{Value, json};

use crate::only_these_tools;

/// Appends the `-c` overrides (each its own argv element, no shell) and puts
/// the token in the child's environment; clears an inherited token otherwise.
/// `other_servers` are the ones a session with only these tools must not have.
pub(crate) fn apply_orchestration(
    cmd: &mut tokio::process::Command,
    launch: Option<&OrchestrationMcpLaunch>,
    other_servers: &[String],
) {
    let Some(launch) = launch else {
        cmd.env_remove(MCP_TOKEN_ENV);
        return;
    };
    // Codex's default per-tool timeout is 60 s, which would cut a blocking
    // wait short; stay above the server's own 60-minute maximum.
    let timeout_sec = MCP_CLIENT_TIMEOUT_MS / 1000;
    let url = toml_string(&launch.url);
    let env = toml_string(MCP_TOKEN_ENV);
    let mut entries = Vec::from_iter(only_these_tools::without_servers(other_servers));
    entries.extend([
        format!("mcp_servers.{MCP_SERVER_NAME}.url={url}"),
        format!("mcp_servers.{MCP_SERVER_NAME}.bearer_token_env_var={env}"),
        format!("mcp_servers.{MCP_SERVER_NAME}.tool_timeout_sec={timeout_sec}"),
    ]);
    if launch.only_these_tools {
        entries.extend(only_these_tools::without_other_tools());
    }
    for entry in entries {
        cmd.arg("-c").arg(entry);
    }
    cmd.env(MCP_TOKEN_ENV, launch.token.expose());
}

/// `-c` values are parsed as TOML; a JSON string literal is a valid TOML
/// basic string for the URL, env-var name and server names we pass.
pub(crate) fn toml_string(value: &str) -> String {
    Value::String(value.to_string()).to_string()
}

/// The `turn/start.additionalContext` entries: how to link files and, with the
/// tools, the orchestration "when to delegate" guidance. Each is an entry of its
/// own because Codex cuts a value over 4,000 bytes. When the model
/// catalog ships its own text for a collaboration mode, Codex drops the
/// client's `developer_instructions`, so a
/// client-supplied value there is not reliably seen by the model.
/// `additionalContext` has no such override — confirmed against the
/// installed codex-cli 0.155.1's own generated schema
/// (`codex app-server generate-json-schema --experimental`,
/// `v2/TurnStartParams.json`): `additionalContext` is a map of
/// `{kind, value}` entries keyed by an opaque source id, independent of
/// `collaborationMode`. `kind: "application"` (the other option is
/// `"untrusted"`) marks this as Mainframe's own trusted guidance rather than
/// agent- or user-supplied content, matching how Codex's own built-in mode
/// text is scoped.
pub(crate) fn additional_context(orchestration: Option<&str>) -> Value {
    let entry = |value: &str| json!({ "kind": "application", "value": value });
    let mut entries = json!({ "mainframe_files": entry(FILE_LINKS_PROMPT) });
    if let Some(prompt) = orchestration {
        entries["mainframe_orchestration"] = entry(prompt);
    }
    entries
}

/// The answer to an `mcpServer/elicitation/request` that raises no gate.
/// Mainframe's own server is accepted without a prompt because the daemon
/// enforces the privilege ceiling itself; a form or link of any other server
/// is declined, in the shape elicitation answers take (not the approval
/// `decision` shape).
pub(crate) fn elicitation_response(params: &Value) -> Value {
    let server = params.get("serverName").and_then(Value::as_str);
    if server == Some(MCP_SERVER_NAME) {
        json!({ "action": "accept" })
    } else {
        tracing::warn!(server, "declined an MCP server's request for user input");
        json!({ "action": "decline" })
    }
}

#[cfg(test)]
#[path = "orchestration_args_tests.rs"]
mod tests;
