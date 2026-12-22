use super::test_support::FailingSettings;
use super::*;
use mainframe_types::adapter::EffortLevel;
use mainframe_types::settings::{BoolString, ProviderConfig};
use mainframe_types::settings_kv::MemorySettings;

/// Provider config is assembled from `<adapterId>.<field>` rows; an
/// out-of-enum value drops only its own field, and a store failure yields the
/// empty config.
#[tokio::test]
async fn provider_config_reads_typed_fields_or_falls_back_to_empty() {
    let claude = MemorySettings::default()
        .with("provider", "claude.defaultModel", "opus")
        .with("provider", "claude.defaultEffort", "high")
        .with("provider", "claude.defaultFast", "true")
        .with("provider", "claude.titleBinary", "not-a-config-field")
        .with("provider", "codex.defaultModel", "gpt")
        .with("general", "gemini.defaultModel", "x");
    let invalid = MemorySettings::default()
        .with("provider", "claude.defaultModel", "opus")
        .with("provider", "claude.personality", "grumpy");
    let typed = ProviderConfig {
        default_model: Some("opus".into()),
        default_effort: Some(EffortLevel::High),
        default_fast: Some(BoolString::True),
        ..ProviderConfig::default()
    };
    let cases: [(&str, &dyn SettingsKv, &str, ProviderConfig); 4] = [
        ("typed fields", &claude, "claude", typed),
        (
            "other category only",
            &claude,
            "gemini",
            ProviderConfig::default(),
        ),
        (
            "out-of-enum value",
            &invalid,
            "claude",
            ProviderConfig {
                default_model: Some("opus".into()),
                ..ProviderConfig::default()
            },
        ),
        (
            "store failure",
            &FailingSettings,
            "claude",
            ProviderConfig::default(),
        ),
    ];
    for (name, settings, adapter_id, expected) in cases {
        assert_eq!(
            get_provider_config(settings, adapter_id).await,
            expected,
            "{name}"
        );
    }
    assert_eq!(
        read_setting(&FailingSettings, "general", "worktreeDir").await,
        None
    );
}
