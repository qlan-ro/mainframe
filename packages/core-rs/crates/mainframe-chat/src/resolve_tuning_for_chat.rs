use std::future::Future;

use mainframe_services::settings::get_provider_config;
use mainframe_types::adapter::AdapterModel;
use mainframe_types::chat::{Chat, ResolvedTuning};
use mainframe_types::model_choice::{CliDefaults, catalog_model, unlisted_model};
use mainframe_types::settings_kv::SettingsKv;

use crate::resolve_tuning::{ProviderTuningDefaults, resolve_tuning};

/// The tuning `chat` runs with: its own effort, the provider setting, the
/// CLI's own configuration, then the model's catalog default. `cli` reads that
/// configuration and is polled only when the chat leaves its model or effort
/// to it. When the read fails (`None`) and nothing else chose an effort, it
/// resolves to `None`: the catalog default would be a guess. On a model no
/// catalog lists, the CLI's own effort stands as configured.
pub async fn resolve_tuning_for_chat(
    chat: &Chat,
    settings: &dyn SettingsKv,
    models: &[AdapterModel],
    cli: impl Future<Output = Option<CliDefaults>>,
) -> ResolvedTuning {
    let model_id = chat.model.as_deref();
    let cfg = get_provider_config(settings, &chat.adapter_id).await;
    let effort_chosen = chat.tuning.effort.flatten().is_some() || cfg.default_effort.is_some();
    let model_listed = models.iter().any(|m| Some(m.id.as_str()) == model_id);
    let cli = if effort_chosen && model_listed {
        Some(CliDefaults::default())
    } else {
        cli.await
    };

    let cli_effort = cli.as_ref().and_then(|c| c.effort);
    let listed = catalog_model(models, model_id, cli.as_ref());
    let unlisted = unlisted_model(model_id.unwrap_or_default());
    let provider = ProviderTuningDefaults {
        default_effort: cfg.default_effort.or(cli_effort),
        default_fast: cfg.default_fast,
        default_ultracode: cfg.default_ultracode,
        default_adaptive_thinking: cfg.default_adaptive_thinking,
    };
    let mut tuning = resolve_tuning(&chat.tuning, &provider, listed.unwrap_or(&unlisted));
    if !effort_chosen && !tuning.ultracode && (cli.is_none() || listed.is_none()) {
        tuning.effort = cli_effort;
    }
    tuning
}

#[cfg(test)]
#[path = "resolve_tuning_for_chat_tests.rs"]
mod tests;
