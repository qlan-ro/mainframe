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
        let tuning = resolve_tuning_for_chat(&chat, &settings, &[probed]).await;
        assert_eq!(tuning.effort, Some(expected), "{case}");
    }
}
