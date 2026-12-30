use serde::{Deserialize, Serialize};

use crate::settings::ExecutionMode;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdapterCapabilities {
    pub plan_mode: bool,
    /// Whether this adapter supports the CLI's native `auto` permission mode.
    pub auto_mode: bool,
    /// Can run a session without writing a vendor transcript (Claude
    /// `--no-session-persistence`, Codex `thread/start.ephemeral`).
    #[serde(default)]
    pub no_persistence: bool,
    /// Whether this adapter can branch a chat's conversation into a new chat.
    /// Absent on the wire (older daemon) deserializes to `false`.
    #[serde(default)]
    pub fork: bool,
    /// Can fold a message into a running turn (`AdapterSession::steer`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub steer: bool,
}

impl AdapterCapabilities {
    /// An adapter without Auto may run it with fewer questions, so the chat asks instead.
    #[must_use]
    pub fn mode_or_interactive(self, mode: ExecutionMode) -> ExecutionMode {
        if mode == ExecutionMode::Auto && !self.auto_mode {
            ExecutionMode::Default
        } else {
            mode
        }
    }
}
