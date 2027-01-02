use serde::{Deserialize, Serialize};

use super::ForkSource;
use crate::chat::ResolvedTuning;
use crate::settings::ExecutionMode;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionOptions {
    #[serde(skip)]
    pub codex_home: Option<std::path::PathBuf>,
    pub project_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    pub mainframe_chat_id: String,
    /// The chat's stored transcript path (`Chat::session_file_path`), when known.
    /// Claude's history load resolves this first, falling back to the path
    /// derived from `project_path` — see `locate_claude_transcript`. Omitted from
    /// the wire shape when absent so it never changes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_file_path: Option<String>,
    /// Set only for a fork's spawn (own session id absent, or present but its
    /// transcript missing). `mainframe-chat`'s `build_history_session` /
    /// `do_load_chat` / `do_start_chat` populate it from `chats.pending_fork`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fork_source: Option<ForkSource>,
}

/// Said to every session in its adapter's own system-prompt channel: a relative link has no folder to start from
/// once it leaves the chat.
pub const FILE_LINKS_PROMPT: &str = "Link each file you cite or made for the user by its absolute path, as in \
     [http.ts:42](/abs/path/http.ts:42), so it opens in Mainframe. \
     Put a path with spaces in angle brackets: [a.ts](</abs/my path/a.ts>). \
     Leave out by-products, such as screenshots you took to check your own work.";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSpawnOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub permission_mode: Option<ExecutionMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan_mode: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub executable_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tuning: Option<ResolvedTuning>,
    /// Overrides the model the CLI uses for its own background calls when the chat
    /// runs against CLIProxyAPI, whose catalog has no Haiku to fall back on.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub small_fast_model: Option<String>,
    /// Legacy hint retained for compatibility; configured overrides are passed through `model`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_model: Option<String>,
    /// Set only for a temporary chat whose adapter reports
    /// `AdapterCapabilities.no_persistence`. The chat layer never sets this for a
    /// non-temporary chat or for an adapter without the capability. A no-persistence
    /// spawn never carries a resume target.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub no_persistence: Option<bool>,
    /// The orchestration MCP endpoint + this spawn's bearer token. Never
    /// serialized: the token lives only here and in the child's environment.
    #[serde(skip)]
    pub orchestration_mcp: Option<crate::orchestration::OrchestrationMcpLaunch>,
    /// Only tools that read, whatever the permission mode allows.
    #[serde(skip)]
    pub read_only: bool,
}
