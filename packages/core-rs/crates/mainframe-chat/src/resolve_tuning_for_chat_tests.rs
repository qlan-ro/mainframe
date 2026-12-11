use super::*;
use mainframe_types::adapter::EffortLevel::{self, High, Low, Max, Medium, Xhigh};
use mainframe_types::settings_kv::MemorySettings;

fn model(id: &str, is_default: bool, supported: &[EffortLevel]) -> AdapterModel {
    serde_json::from_value(serde_json::json!({
        "id": id, "label": id, "isDefault": is_default, "supportedEfforts": supported
    }))
    .unwrap()
}

#[tokio::test]
async fn the_effort_is_the_chats_own_or_the_stored_default_on_the_probed_model() {
    let full = [Low, Medium, High, Xhigh, Max];
    for (case, probed, chat_model, own, expected) in [
        (
            "supported by the model",
            model("opus[1m]", false, &full),
            "opus[1m]",
            Some(Xhigh),
            Xhigh,
        ),
        (
            "alias of the default model",
            model("claude-x", true, &[Low, High]),
            "default",
            Some(Low),
            Low,
        ),
        (
            "no effort of its own",
            model("opus", false, &[Low, High]),
            "opus",
            None,
            High,
        ),
    ] {
        let mut chat = crate::test_support::test_chat("c");
        chat.model = Some(chat_model.to_string());
        chat.tuning.effort = own.map(Some);
        let settings = MemorySettings::default().with("provider", "claude.defaultEffort", "high");
        let cli = async {
            assert_eq!(chat_model, "default", "read although nothing depends on it");
            None
        };
        let tuning = resolve_tuning_for_chat(&chat, &settings, &[probed], cli).await;
        assert_eq!(tuning.effort, Some(expected), "{case}");
    }
}

#[tokio::test]
async fn an_effort_nobody_chose_is_the_clis_own_before_the_catalogs() {
    let config = |model: Option<&str>, effort| {
        Some(CliDefaults {
            model: model.map(str::to_string),
            effort,
        })
    };
    let mut small = model("small", true, &[Low, High]);
    small.default_effort = Some(Low);
    let mut big = model("big", false, &[Medium, Xhigh]);
    big.default_effort = Some(Medium);
    let models = [small, big];
    for (case, chat_model, cli, expected) in [
        ("configured", "small", config(None, Some(High)), Some(High)),
        (
            "configured above what the model supports",
            "small",
            config(None, Some(Max)),
            Some(Low),
        ),
        ("not configured", "small", config(None, None), Some(Low)),
        ("unreadable", "small", None, None),
        (
            "on the model the CLI is configured for",
            "default",
            config(Some("big"), None),
            Some(Medium),
        ),
        (
            "on a configured model outside the catalog",
            "default",
            config(None, Some(High)),
            Some(High),
        ),
    ] {
        let mut chat = crate::test_support::test_chat("c");
        chat.adapter_id = "codex".into();
        chat.model = Some(chat_model.into());
        let settings = MemorySettings::default();
        let tuning = resolve_tuning_for_chat(&chat, &settings, &models, async { cli }).await;
        assert_eq!(tuning.effort, expected, "{case}");
    }

    let mut chat = crate::test_support::test_chat("c");
    chat.adapter_id = "codex".into();
    let settings = MemorySettings::default();
    let cli = config(Some("custom"), Some(High));
    let tuning = resolve_tuning_for_chat(&chat, &settings, &[], async { cli }).await;
    assert_eq!(tuning.effort, Some(High), "no catalog");
}

#[tokio::test]
async fn ultracode_runs_at_xhigh_whatever_the_cli_is_configured_for() {
    let mut probed = model("opus", true, &[Low, High, Xhigh]);
    probed.supports_ultracode = Some(true);
    let chat = crate::test_support::test_chat("c");
    let settings = MemorySettings::default().with("provider", "claude.defaultUltracode", "true");
    let tuning = resolve_tuning_for_chat(&chat, &settings, &[probed], async { None }).await;
    assert_eq!((tuning.ultracode, tuning.effort), (true, Some(Xhigh)));
}
