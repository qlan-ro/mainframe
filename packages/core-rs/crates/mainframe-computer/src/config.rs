use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use mainframe_types::settings_kv::SettingsKv;

use crate::peer::PeerCheck;

/// The row in the settings store: `"true"` switches Computer Use on.
pub const SETTING_CATEGORY: &str = "general";
pub const SETTING_KEY: &str = "computerUse.enabled";
/// A [`mainframe_types::settings::ComputerModel`] as JSON; no row is the chat's own.
pub const SETTING_MODEL_KEY: &str = "computerUse.model";

#[derive(Debug, Clone, Copy)]
pub struct Timing {
    pub heartbeat: Duration,
    /// Either side closes a connection it heard nothing on for this long.
    pub silence: Duration,
    pub retry: Duration,
    pub handshake: Duration,
    pub status: Duration,
    pub observe: Duration,
    pub approval: Duration,
    pub action: Duration,
    /// The most that all actions of a batch get together.
    pub batch: Duration,
    /// For the look at the window after them.
    pub view: Duration,
    /// On top of a batch's actions, for the reply to travel.
    pub grace: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Self {
            heartbeat: Duration::from_secs(2),
            silence: Duration::from_secs(6),
            retry: Duration::from_secs(3),
            handshake: Duration::from_secs(5),
            status: Duration::from_secs(3),
            observe: Duration::from_secs(10),
            approval: Duration::from_secs(310),
            action: Duration::from_secs(5),
            batch: Duration::from_secs(30),
            view: Duration::from_secs(3),
            grace: Duration::from_secs(2),
        }
    }
}

impl Timing {
    pub(crate) fn batch(&self, actions: usize) -> Duration {
        let actions = self.action * u32::try_from(actions).unwrap_or(u32::MAX);
        actions.min(self.batch) + self.view + self.grace
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    /// Every chat's state, or the always allowed apps.
    All,
    /// This chat's state.
    Chat(String),
    /// A panel for this chat opened or closed.
    Waiting(String),
}

pub type OnChange = Box<dyn Fn(Change) + Send + Sync>;

pub struct ComputerConfig {
    pub socket: PathBuf,
    pub daemon_version: String,
    /// This computer can have it at all: a person's own Mac.
    pub supported: bool,
    pub settings: Arc<dyn SettingsKv>,
    pub peer: Arc<dyn PeerCheck>,
    pub timing: Timing,
    pub on_change: OnChange,
}
