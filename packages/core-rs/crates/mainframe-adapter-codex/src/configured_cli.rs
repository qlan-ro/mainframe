//! The `codex` a call runs outside a live chat session: the Executable Path
//! from Settings, else the one on `PATH`.

use std::sync::Arc;

use mainframe_types::settings_kv::SettingsKv;

#[derive(Clone, Default)]
pub(crate) struct ConfiguredCli(Option<Arc<dyn SettingsKv>>);

impl ConfiguredCli {
    pub(crate) fn new(settings: Arc<dyn SettingsKv>) -> Self {
        Self(Some(settings))
    }

    pub(crate) async fn executable(&self) -> String {
        let configured = match &self.0 {
            Some(settings) => settings.get("provider", "codex.executablePath").await,
            None => Ok(None),
        };
        configured
            .inspect_err(|err| tracing::warn!(error = %err, "codex executable path read failed"))
            .ok()
            .flatten()
            .filter(|path| !path.is_empty())
            .unwrap_or_else(|| "codex".to_owned())
    }
}
