//! A session that has Mainframe's tools and nothing else that acts. Codex has
//! no one switch for that, so each of its own tools goes by itself, and the
//! person's MCP servers go by name.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use mainframe_adapter_api::AdapterError;
use mainframe_types::orchestration::MCP_SERVER_NAME;
use serde::Deserialize;
use serde::de::IgnoredAny;
use serde_json::{Value, json};

use crate::orchestration_args::toml_string;
use crate::session::spawn_temp_app_server;

const READ_TIMEOUT: Duration = Duration::from_secs(10);
const UNREADABLE: AdapterError = AdapterError::Unavailable(
    "The session didn't start, because Mainframe couldn't read which MCP servers Codex has. Run \
     `codex mcp list` in the project's folder to see what is wrong.",
);

/// With no approvals and no environment, `apply_patch` stays listed but only
/// fails, and nobody is asked.
pub(crate) const APPROVAL_POLICY: &str = "never";
pub(crate) const SANDBOX: &str = "read-only";

/// `agents.enabled` alone loses to the person's own `features.multi_agent_v2`.
const NO_OTHER_TOOLS: [&str; 14] = [
    "features.shell_tool=false",
    "agents.enabled=false",
    "features.multi_agent=false",
    "features.multi_agent_v2=false",
    "features.agent_message_board=false",
    "features.apps=false",
    "features.plugins=false",
    "features.image_generation=false",
    "features.view_image=false",
    "features.goals=false",
    "features.config_tools=false",
    "features.request_permissions_tool=false",
    "tools.experimental_request_user_input.enabled=false",
    "web_search=\"disabled\"",
];

/// The names of the person's MCP servers in `cwd`, the project's own included.
pub(crate) async fn other_servers(
    executable: &str,
    cwd: &Path,
    path: &str,
    codex_home: Option<&Path>,
) -> Result<Vec<String>, AdapterError> {
    let read = async {
        let client = spawn_temp_app_server(executable, Some(cwd), true, path, codex_home).await?;
        let params = json!({ "cwd": cwd, "includeLayers": false });
        let config = client.request("config/read", Some(params)).await;
        client.close();
        names(config?)
    };
    // The cause stays out of the log: it can quote the person's configuration.
    match tokio::time::timeout(READ_TIMEOUT, read).await {
        Ok(Ok(names)) => Ok(names),
        Ok(Err(_)) | Err(_) => Err(UNREADABLE),
    }
}

/// The answer holds commands, environments and tokens. Only the names leave here.
fn names(config: Value) -> Result<Vec<String>, AdapterError> {
    #[derive(Deserialize)]
    struct Answer {
        config: Config,
    }
    #[derive(Deserialize)]
    struct Config {
        mcp_servers: BTreeMap<String, IgnoredAny>,
    }
    let Answer { config } = serde_json::from_value(config)?;
    let names = config.mcp_servers.into_keys();
    Ok(names.filter(|name| name != MCP_SERVER_NAME).collect())
}

/// Switches `servers` off. It goes before Mainframe's own entries, which it
/// would replace. A table, because a key can't hold a name with a dot.
pub(crate) fn without_servers(servers: &[String]) -> Option<String> {
    let off: Vec<_> = servers
        .iter()
        .map(|name| format!("{}={{enabled=false}}", toml_string(name)))
        .collect();
    (!off.is_empty()).then(|| format!("mcp_servers={{{}}}", off.join(",")))
}

/// The sandbox stops a command from writing. An app, a plugin or an MCP server
/// works outside of it.
pub(crate) fn keep_to_reading(cmd: &mut tokio::process::Command, servers: &[String]) {
    let off = ["features.apps=false", "features.plugins=false"].map(str::to_owned);
    for entry in without_servers(servers).into_iter().chain(off) {
        cmd.arg("-c").arg(entry);
    }
}

/// Goes after Mainframe's own entries. Its tools need the approval ahead,
/// because [`APPROVAL_POLICY`] refuses what would ask.
pub(crate) fn without_other_tools() -> impl Iterator<Item = String> {
    let ours = format!("mcp_servers.{MCP_SERVER_NAME}.default_tools_approval_mode=\"approve\"");
    NO_OTHER_TOOLS
        .into_iter()
        .map(str::to_owned)
        .chain(Some(ours))
}

#[cfg(test)]
#[path = "only_these_tools_tests.rs"]
mod tests;
