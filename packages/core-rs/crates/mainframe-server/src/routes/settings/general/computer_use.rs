use mainframe_computer::{SETTING_KEY, SETTING_MODEL_KEY};
use mainframe_db::{DbError, SettingsRepository};
use mainframe_types::serde_util::double_option;
use mainframe_types::settings::ComputerModel;
use serde::Deserialize;

use super::{GENERAL, set_or_delete};

/// Each key changes on its own. `model: null` is each chat's own model again.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Patch {
    enabled: Option<bool>,
    #[serde(default, deserialize_with = "double_option")]
    model: Option<Option<ComputerModel>>,
}

/// One that can't be read counts as none, as it does for the chats.
pub(super) fn stored_model(stored: Option<String>) -> Option<ComputerModel> {
    serde_json::from_str(&stored?)
        .inspect_err(|error| tracing::warn!(%error, "the stored Computer Use model is broken"))
        .ok()
}

pub(super) fn write(settings: &SettingsRepository, patch: Patch) -> Result<(), DbError> {
    if let Some(enabled) = patch.enabled {
        let value = enabled.to_string();
        set_or_delete(settings, GENERAL, SETTING_KEY, &value, !enabled)?;
    }
    match patch.model {
        Some(Some(model)) => {
            let value = serde_json::to_string(&model)?;
            settings.set(GENERAL, SETTING_MODEL_KEY, &value)
        }
        Some(None) => settings.delete(GENERAL, SETTING_MODEL_KEY),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use crate::ctx::AppCtx;
    use crate::routes::route_test_support::RouteClient;

    async fn change(client: &RouteClient, patch: Value) -> Value {
        let body = json!({ "computerUse": patch });
        client.data("PUT /api/settings/general", body).await;
        let mut general = client.data("GET /api/settings/general", "").await;
        assert!(general.get("computerUse.model").is_none());
        general["computerUse"].take()
    }

    #[tokio::test]
    async fn the_model_and_the_switch_change_without_each_other() {
        let client = RouteClient::start(AppCtx::test_ctx()).await;
        let on = change(&client, json!({ "enabled": true })).await;
        assert_eq!(on, json!({ "enabled": true }));

        let model = json!({ "adapterId": "codex", "model": "quick", "effort": "low" });
        let both = json!({ "enabled": true, "model": model });
        assert_eq!(change(&client, json!({ "model": model })).await, both);
        // As a client from before the choice of a model writes it.
        let off = json!({ "enabled": false, "model": model });
        assert_eq!(change(&client, json!({ "enabled": false })).await, off);
        let own = change(&client, json!({ "model": null })).await;
        assert_eq!(own, json!({ "enabled": false }));
    }
}
