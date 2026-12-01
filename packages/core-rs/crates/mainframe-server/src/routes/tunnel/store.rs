//! Where the tunnel routes read and write the persisted tunnel config. The
//! routes take it as a seam so their tests never touch the real `config.json`
//! and can make a write fail.

use mainframe_runtime::config::{
    ConfigError, PartialMainframeConfig, disable_tunnel, get_config, save_config,
};

/// The persisted remote-access tunnel settings the routes use.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct StoredTunnel {
    /// Whether the daemon brings the tunnel up when it starts.
    pub(super) enabled: bool,
    pub(super) token: Option<String>,
    pub(super) url: Option<String>,
}

pub(super) trait TunnelConfigStore: Send + Sync {
    /// The persisted settings, or `None` when they cannot be read.
    fn load(&self) -> Option<StoredTunnel>;
    fn save(&self, partial: PartialMainframeConfig) -> Result<(), ConfigError>;
    /// Turn the tunnel off and, with `clear_credentials`, forget its token and
    /// URL, in one atomic write: on failure nothing changed.
    fn disable(&self, clear_credentials: bool) -> Result<(), ConfigError>;
}

/// `config.json` under the daemon's data dir.
pub(super) struct RuntimeConfigStore;

impl TunnelConfigStore for RuntimeConfigStore {
    fn load(&self) -> Option<StoredTunnel> {
        get_config()
            .inspect_err(|error| tracing::warn!(%error, "tunnel config read failed"))
            .ok()
            .map(|config| StoredTunnel {
                enabled: config.tunnel.unwrap_or(false),
                token: config.tunnel_token,
                url: config.tunnel_url,
            })
    }

    fn save(&self, partial: PartialMainframeConfig) -> Result<(), ConfigError> {
        save_config(partial)
    }

    fn disable(&self, clear_credentials: bool) -> Result<(), ConfigError> {
        disable_tunnel(clear_credentials)
    }
}
