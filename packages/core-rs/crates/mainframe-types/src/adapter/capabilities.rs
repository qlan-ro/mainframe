use crate::settings::ExecutionMode;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdapterCapabilities {
    pub plan_mode: bool,
    /// Whether this adapter supports the CLI's native `auto` permission mode.
    pub auto_mode: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub no_unattended: bool,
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
    pub fn supported_mode(self, mode: ExecutionMode) -> ExecutionMode {
        match mode {
            ExecutionMode::Yolo if self.no_unattended => ExecutionMode::Default,
            other => other,
        }
    }
}
