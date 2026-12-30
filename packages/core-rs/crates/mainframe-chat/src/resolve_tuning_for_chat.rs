use std::future::Future;

use mainframe_services::settings::get_provider_config;
use mainframe_types::adapter::AdapterModel;
use mainframe_types::chat::{Chat, ResolvedTuning};
use mainframe_types::model_choice::{
    CliDefaults, catalog_model, find_model, inherits_model, unlisted_model,
};
use mainframe_types::settings_kv::SettingsKv;

use crate::resolve_tuning::{ProviderTuningDefaults, resolve_tuning};

/// The tuning `chat` runs with; `cli` is polled only when its model or effort is left to the CLI.
/// `session_model` is what the session runs when the chat leaves its model open.
pub async fn resolve_tuning_for_chat(
    chat: &Chat,
    session_model: Option<&str>,
    settings: &dyn SettingsKv,
    models: &[AdapterModel],
    cli: impl Future<Output = Option<CliDefaults>>,
) -> ResolvedTuning {
    let own_model = chat.model.as_deref();
    let model_id = match inherits_model(own_model) {
        true => session_model.or(own_model),
        false => own_model,
    };
    let cfg = get_provider_config(settings, &chat.adapter_id).await;
    let chosen = chat.tuning.effort.flatten().or(cfg.default_effort);
    let model_listed = model_id.is_some_and(|id| find_model(models, id).is_some());
    let cli = if chosen.is_some() && model_listed {
        Some(CliDefaults::default())
    } else {
        cli.await
    };

    let configured = cli.as_ref().and_then(|c| c.model.as_deref());
    let listed = catalog_model(models, model_id, configured);
    let unlisted = unlisted_model(model_id.unwrap_or_default());
    let requested = chosen.or(cli.as_ref().and_then(|c| c.effort));
    let provider = ProviderTuningDefaults {
        default_effort: requested,
        default_fast: cfg.default_fast,
        default_ultracode: cfg.default_ultracode,
        default_adaptive_thinking: cfg.default_adaptive_thinking,
    };
    let mut tuning = resolve_tuning(&chat.tuning, &provider, listed.unwrap_or(&unlisted));
    // Clamping to another model's efforts, or taking its default, would be a guess.
    let named = !inherits_model(model_id);
    // A concrete entry marked default is only the picker's first choice when the CLI names no model.
    let picked = configured.is_none() && listed.is_some_and(|m| !inherits_model(Some(&m.id)));
    let model_unknown = listed.is_none() || (!model_listed && (named || cli.is_none() || picked));
    if !tuning.ultracode && (model_unknown || (cli.is_none() && requested.is_none())) {
        tuning.effort = requested;
    }
    tuning
}

#[cfg(test)]
#[path = "resolve_tuning_for_chat_tests.rs"]
mod tests;
