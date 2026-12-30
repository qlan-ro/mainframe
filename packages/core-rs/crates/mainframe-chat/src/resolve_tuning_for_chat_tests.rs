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
        let tuning = resolve_tuning_for_chat(&chat, None, &settings, &[probed], cli).await;
        assert_eq!(tuning.effort, Some(expected), "{case}");
    }
}

#[tokio::test]
async fn a_codex_effort_is_the_chats_own_then_the_clis_then_that_of_the_model_codex_runs() {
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
    for (case, chat_model, own, cli, expected) in [
        (
            "configured",
            "small",
            None,
            config(None, Some(High)),
            Some(High),
        ),
        (
            "configured above what the model supports",
            "small",
            None,
            config(None, Some(Max)),
            Some(Low),
        ),
        (
            "not configured",
            "small",
            None,
            config(None, None),
            Some(Low),
        ),
        ("unreadable", "small", None, None, None),
        (
            "configured model, no configured effort",
            "default",
            None,
            config(Some("big"), None),
            Some(Medium),
        ),
        (
            "own effort, only the configured model supports it",
            "default",
            Some(Xhigh),
            config(Some("big"), None),
            Some(Xhigh),
        ),
        (
            "own effort, unreadable model",
            "default",
            Some(Xhigh),
            None,
            Some(Xhigh),
        ),
        (
            "configured model outside the catalog",
            "default",
            None,
            config(Some("custom"), Some(Max)),
            Some(Max),
        ),
        (
            "configured model outside the catalog, no effort",
            "default",
            None,
            config(Some("custom"), None),
            None,
        ),
    ] {
        let mut chat = crate::test_support::test_chat("c");
        chat.adapter_id = "codex".into();
        chat.model = Some(chat_model.into());
        chat.tuning.effort = own.map(Some);
        let settings = MemorySettings::default();
        let tuning = resolve_tuning_for_chat(&chat, None, &settings, &models, async { cli }).await;
        assert_eq!(tuning.effort, expected, "{case}");
    }
}

#[tokio::test]
async fn an_effort_is_clamped_to_the_model_the_session_runs() {
    let mut big = model("big", false, &[Low, Xhigh]);
    big.resolved_model = Some("concrete".into());
    let models = [model("small", true, &[Low, High]), big];
    for (case, own_model, session_model, expected) in [
        ("the chat's own", Some("small"), Some("big"), High),
        ("its concrete id", Some("concrete"), None, Xhigh),
        ("the session's, none stored", None, Some("big"), Xhigh),
        (
            "the session's, left open",
            Some("default"),
            Some("big"),
            Xhigh,
        ),
    ] {
        let mut chat = crate::test_support::test_chat("c");
        chat.model = own_model.map(str::to_string);
        chat.tuning.effort = Some(Some(Xhigh));
        let settings = MemorySettings::default();
        let cli = async { panic!("{case}: nothing is left to the CLI") };
        let tuning = resolve_tuning_for_chat(&chat, session_model, &settings, &models, cli).await;
        assert_eq!(tuning.effort, Some(expected), "{case}");
    }
}

#[tokio::test]
async fn a_running_model_outside_the_catalog_keeps_the_effort_chosen_for_it() {
    let mut small = model("small", true, &[Low, High]);
    small.default_effort = Some(Low);
    for (case, own_model, own, configured, expected) in [
        ("the CLI's", "default", None, Some(Xhigh), Some(Xhigh)),
        ("the chat's own", "custom", Some(Xhigh), None, Some(Xhigh)),
        ("none anywhere", "custom", None, None, None),
    ] {
        let mut chat = crate::test_support::test_chat("c");
        chat.adapter_id = "codex".into();
        chat.model = Some(own_model.into());
        chat.tuning.effort = own.map(Some);
        let cli = async {
            Some(CliDefaults {
                model: Some("custom".into()),
                effort: configured,
            })
        };
        let settings = MemorySettings::default();
        let models = [small.clone()];
        let tuning = resolve_tuning_for_chat(&chat, Some("custom"), &settings, &models, cli).await;
        assert_eq!(tuning.effort, expected, "{case}");
    }
}

#[tokio::test]
async fn an_unnamed_session_model_is_not_taken_for_the_pickers_first_one() {
    let mut first = model("gemini-first", true, &[Low, High]);
    first.default_effort = Some(Low);
    let models = [first];
    for (case, own, stored, expected) in [
        ("nothing chosen", None, "", None),
        ("the chat's own", Some(Max), "", Some(Max)),
        ("the provider default", None, "medium", Some(Medium)),
    ] {
        let mut chat = crate::test_support::test_chat("c");
        chat.adapter_id = "agy".into();
        chat.model = None;
        chat.tuning.effort = own.map(Some);
        let settings = MemorySettings::default().with("provider", "agy.defaultEffort", stored);
        let cli = async { Some(CliDefaults::default()) };
        let tuning = resolve_tuning_for_chat(&chat, None, &settings, &models, cli).await;
        assert_eq!(tuning.effort, expected, "{case}");
    }
}

#[tokio::test]
async fn ultracode_runs_at_xhigh_whatever_the_cli_is_configured_for() {
    let mut probed = model("opus", true, &[Low, High, Xhigh]);
    probed.supports_ultracode = Some(true);
    let chat = crate::test_support::test_chat("c");
    let settings = MemorySettings::default().with("provider", "claude.defaultUltracode", "true");
    let tuning = resolve_tuning_for_chat(&chat, None, &settings, &[probed], async { None }).await;
    assert_eq!((tuning.ultracode, tuning.effort), (true, Some(Xhigh)));
}

#[tokio::test]
async fn ignores_stored_fast_on_a_claude_model_without_fast_mode() {
    use mainframe_adapter_api::Adapter;
    let models = mainframe_adapter_claude::adapter::ClaudeAdapter::default().catalog();
    let settings = MemorySettings::default();
    let mut chat = crate::test_support::test_chat("c");
    chat.adapter_id = "claude".into();
    chat.tuning.fast = Some(Some(true));
    for (id, fast) in [
        ("claude-opus-4-8", false),
        ("claude-opus-4-7", false),
        ("claude-opus-5", true),
    ] {
        chat.model = Some(id.into());
        let tuning = resolve_tuning_for_chat(&chat, None, &settings, &models, async { None }).await;
        assert_eq!(tuning.fast, fast, "{id}");
    }
}
