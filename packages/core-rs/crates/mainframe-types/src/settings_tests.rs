use super::*;

#[test]
fn execution_mode_strings_match_persisted_names() {
    for (mode, expected) in [
        (ExecutionMode::Default, "default"),
        (ExecutionMode::AcceptEdits, "acceptEdits"),
        (ExecutionMode::Auto, "auto"),
        (ExecutionMode::Yolo, "yolo"),
    ] {
        assert_eq!(mode.as_str(), expected);
        assert_eq!(serde_json::to_value(mode).unwrap(), expected);
    }
}

#[test]
fn provider_config_omits_all_absent_fields() {
    let cfg = ProviderConfig::default();
    assert_eq!(serde_json::to_string(&cfg).unwrap(), "{}");
}

#[test]
fn notification_defaults_match_ts_constant() {
    let json = serde_json::to_string(&NotificationConfig::default()).unwrap();
    assert_eq!(
        json,
        r#"{"chat":{"taskComplete":true,"sessionError":true,"attentionRequest":true},"permission":{"toolRequest":true,"userQuestion":true,"planApproval":true},"other":{"plugin":true}}"#
    );
}

#[test]
fn general_defaults_match_ts_constant() {
    assert_eq!(GeneralConfig::default().worktree_dir, ".worktrees");
    assert_eq!(
        GeneralConfig::default().update_channel,
        UpdateChannel::Stable
    );
    assert_eq!(GeneralConfig::default().default_adapter_id, None);
}

/// `defaultAdapterId` always serializes (as `null` when absent) — no
/// `skip_serializing_if`, so the general settings payload always carries the
/// key rather than omitting it.
#[test]
fn general_config_default_adapter_id_serializes_as_explicit_null() {
    let value = serde_json::to_value(GeneralConfig::default()).unwrap();
    assert_eq!(value["defaultAdapterId"], serde_json::Value::Null);
}
