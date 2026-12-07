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
    fn load(&self) -> impl Future<Output = Result<StoredTunnel, ConfigError>> + Send;
    fn save(
        &self,
        partial: PartialMainframeConfig,
    ) -> impl Future<Output = Result<(), ConfigError>> + Send;
    fn disable(
        &self,
        clear_credentials: bool,
    ) -> impl Future<Output = Result<(), ConfigError>> + Send;
}

pub(super) struct RuntimeConfigStore;

async fn persist<T: Send + 'static>(
    operation: impl FnOnce() -> Result<T, ConfigError> + Send + 'static,
) -> Result<T, ConfigError> {
    tokio::task::spawn_blocking(operation)
        .await
        .map_err(|err| ConfigError::Io(std::io::Error::other(err)))?
}

impl TunnelConfigStore for RuntimeConfigStore {
    async fn load(&self) -> Result<StoredTunnel, ConfigError> {
        persist(|| {
            let config = get_config()?;
            Ok(StoredTunnel {
                enabled: config.tunnel.unwrap_or(false),
                token: config.tunnel_token,
                url: config.tunnel_url,
            })
        })
        .await
    }

    async fn save(&self, partial: PartialMainframeConfig) -> Result<(), ConfigError> {
        persist(move || save_config(partial)).await
    }

    async fn disable(&self, clear_credentials: bool) -> Result<(), ConfigError> {
        persist(move || disable_tunnel(clear_credentials)).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(flavor = "current_thread")]
    async fn persistence_runs_on_a_blocking_thread() {
        let worker = std::thread::current().id();
        let store = persist(|| Ok(std::thread::current().id())).await.unwrap();
        assert_ne!(worker, store);
    }
}
