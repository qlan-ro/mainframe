//! Where the tunnel routes read and write the persisted tunnel config. The
//! routes take it as a seam so their tests never touch the real `config.json`
//! and can make a write fail.

use mainframe_runtime::config::{
    ConfigError, MainframeConfig, PartialMainframeConfig, clear_tunnel_credentials, get_config,
    save_config,
};

pub(super) trait TunnelConfigStore: Send + Sync {
    /// The persisted config, or `None` when it cannot be read.
    fn load(&self) -> Option<MainframeConfig>;
    fn save(&self, partial: PartialMainframeConfig) -> Result<(), ConfigError>;
    fn clear_credentials(&self) -> Result<(), ConfigError>;
}

/// `config.json` under the daemon's data dir.
pub(super) struct RuntimeConfigStore;

impl TunnelConfigStore for RuntimeConfigStore {
    fn load(&self) -> Option<MainframeConfig> {
        get_config()
            .inspect_err(|error| tracing::warn!(%error, "tunnel config read failed"))
            .ok()
    }

    fn save(&self, partial: PartialMainframeConfig) -> Result<(), ConfigError> {
        save_config(partial)
    }

    fn clear_credentials(&self) -> Result<(), ConfigError> {
        clear_tunnel_credentials()
    }
}
