use serde::{Deserialize, Serialize};

use crate::adapter::EffortLevel;

/// Providers whose sessions get Mainframe's own tools, so only their models
/// can drive an app.
pub const COMPUTER_USE_ADAPTERS: [&str; 2] = ["claude", "codex"];

/// Whether agents may see and control a Mac app. Each app still needs
/// the person's approval in the helper.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerUseConfig {
    pub enabled: bool,
    /// The model that drives the apps. `None` is the chat's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<ComputerModel>,
}

/// A model the person chose to drive apps for every chat.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ComputerModel {
    pub adapter_id: String,
    pub model: String,
    /// `None` is the provider's default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<EffortLevel>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub fast: bool,
}
