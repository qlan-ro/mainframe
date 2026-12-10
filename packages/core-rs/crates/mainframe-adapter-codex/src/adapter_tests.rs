use super::*;
use mainframe_types::adapter::EffortLevel;
use serde_json::json;

#[test]
fn invalidate_catalog_drops_the_lifetime_model_cache() {
    let adapter = CodexAdapter::default();
    *adapter.cached_models.lock_recover() = Some(vec![map_codex_model(&ModelInfo::default())]);
    assert_eq!(adapter.catalog().len(), 1);
    adapter.invalidate_catalog();
    assert!(adapter.catalog().is_empty());
}

#[test]
fn maps_efforts_default_fast_tier_personality_is_default() {
    let efforts = ["low", "medium", "high", "xhigh", "ultra"]
        .map(|effort| json!({ "reasoningEffort": effort, "description": "" }));
    let list: ModelListResult = serde_json::from_value(json!({ "data": [
        { "id": "gpt-6.1-terra", "supportsPersonality": true, "additionalSpeedTiers": ["fast"],
          "defaultReasoningEffort": "ultra", "supportedReasoningEfforts": efforts },
        { "id": "some-future-model" },
    ]}))
    .unwrap();

    let model = map_codex_model(&list.data[0]);
    use EffortLevel::{High, Low, Medium, Ultra, Xhigh};
    assert_eq!(
        model.supported_efforts,
        Some(vec![Low, Medium, High, Xhigh, Ultra])
    );
    assert_eq!(model.default_effort, Some(Ultra));
    assert_eq!(model.supports_fast, Some(true));
    assert_eq!(model.supports_personality, Some(true));
    assert_eq!(model.context_window, Some(500_000));
    let unknown = map_codex_model(&list.data[1]);
    assert_eq!(unknown.id, "some-future-model");
    assert_eq!(unknown.context_window, Some(272_000));
}
