use mainframe_types::settings::{PROVIDER_CONFIG_FIELDS, ProviderConfig};
use mainframe_types::settings_kv::SettingsKv;
use serde_json::{Map, Value};

/// One adapter's typed provider settings, assembled from its `provider` rows
/// (`<adapterId>.<field>`). A store failure is logged and yields the empty
/// config, so callers use their built-in defaults. A stored value this build
/// cannot read (an enum value from a newer build) leaves only its own field
/// unset.
pub async fn get_provider_config(settings: &dyn SettingsKv, adapter_id: &str) -> ProviderConfig {
    let rows = match settings.get_by_category("provider").await {
        Ok(rows) => rows,
        Err(err) => {
            tracing::warn!(error = %err, category = "provider", adapter_id, "provider settings read failed; using defaults");
            return ProviderConfig::default();
        }
    };
    let mut cfg: Map<String, Value> = Map::new();
    for field in PROVIDER_CONFIG_FIELDS {
        let Some(value) = rows.get(&format!("{adapter_id}.{field}")) else {
            continue;
        };
        let entry = Map::from_iter([((*field).to_string(), Value::String(value.clone()))]);
        // Never logs the value, or serde's message that quotes it: a system prompt is user text.
        if serde_json::from_value::<ProviderConfig>(Value::Object(entry)).is_err() {
            tracing::warn!(adapter_id, field, "ignoring an unreadable provider setting");
            continue;
        }
        cfg.insert((*field).to_string(), Value::String(value.clone()));
    }
    serde_json::from_value(Value::Object(cfg)).unwrap_or_default()
}
