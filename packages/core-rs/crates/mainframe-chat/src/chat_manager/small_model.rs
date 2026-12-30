//! Short texts from the model that names sessions.
use super::ChatShared;
use crate::title_generator::resolve_title_binary;
use mainframe_services::settings::read_setting;

impl ChatShared {
    /// Whether Mainframe may write small texts on its own. One setting covers names and the rest.
    pub(crate) async fn small_model_enabled(&self) -> bool {
        let settings = self.deps.settings();
        let disabled = read_setting(settings, "general", "titleGeneration.disabled").await;
        disabled.as_deref() != Some("true")
    }

    /// What the adapter's small model answers to `prompt`, or `None` when it can't.
    pub(crate) async fn write_short(&self, adapter_id: &str, prompt: &str) -> Option<String> {
        let binary = resolve_title_binary(self.deps.settings(), adapter_id).await;
        self.deps.write_short(adapter_id, prompt, &binary).await
    }
}
