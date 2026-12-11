//! What the caller may start: the adapters, and what a chat on one gets when
//! its model or effort is left open.

use mainframe_types::adapter::{AdapterModel, EffortLevel};
use mainframe_types::model_choice::CliDefaults;

#[derive(Debug, Clone, PartialEq)]
pub struct AdapterView {
    pub id: String,
    pub name: String,
    pub installed: bool,
    pub available: bool,
    pub unavailable_reason: Option<String>,
    pub models: Vec<AdapterModel>,
    pub steer: bool,
    /// Whether this adapter has a distinct `auto` permission mode
    /// (`AdapterCapabilities::auto_mode`). Codex does not: its `default`,
    /// `acceptEdits`, and `auto` all map to the same real privilege
    /// (`permission_mode_policy`), the UI cannot select it, and
    /// `switch_plan.rs` converts `auto` to `default` on a switch there —
    /// so an inherited mode must never land on `auto` for an adapter this
    /// is `false` for (`tools::launch_common::clamp_inherited_mode`).
    pub auto_mode: bool,
}

/// What an adapter gives a chat that leaves its model or effort open: the
/// user's Mainframe provider settings, then the CLI's own configuration.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LaunchDefaults {
    pub model: Option<String>,
    pub effort: Option<EffortLevel>,
    /// Runs every model that supports it at `xhigh`, whatever the effort.
    pub ultracode: bool,
    /// `None` when the configuration could not be read.
    pub cli: Option<CliDefaults>,
}
