use mainframe_types::settings_kv::SettingsKv as _;

use super::*;

fn codex_chat(model: Option<&str>) -> Chat {
    let mut chat = test_chat("c1");
    chat.adapter_id = "codex".into();
    chat.model = model.map(str::to_owned);
    chat
}

#[tokio::test]
async fn use_cli_setting_leaves_an_inherited_named_default() {
    struct Row {
        name: &'static str,
        provider_default: Option<&'static str>,
        stored: Option<&'static str>,
        switches: bool,
    }
    let rows = [
        Row {
            name: "chat inherits the provider's named default",
            provider_default: Some("gpt-6-sol"),
            stored: None,
            switches: true,
        },
        Row {
            name: "no named default: no stored model already runs the CLI's",
            provider_default: None,
            stored: None,
            switches: false,
        },
        Row {
            name: "repeated explicit default",
            provider_default: Some("gpt-6-sol"),
            stored: Some("default"),
            switches: false,
        },
    ];
    for row in rows {
        let session = Arc::new(FakeSession::spawned());
        let cell = cell_with_chat(codex_chat(row.stored), session.clone());
        let manager = Harness::new(Setup::new(cell.clone()));
        if let Some(model) = row.provider_default {
            manager
                .deps
                .settings
                .set("provider", "codex.defaultModel", model)
                .await
                .unwrap();
        }

        manager
            .update_chat_config("c1", None, Some("default".into()), None, None)
            .await
            .unwrap();

        let (calls, persisted) = if row.switches {
            (
                vec!["default".to_string()],
                vec![Some("default".to_string())],
            )
        } else {
            (Vec::new(), Vec::new())
        };
        assert_eq!(
            *session.set_model_calls.lock().unwrap(),
            calls,
            "{}",
            row.name
        );
        let updates: Vec<_> = manager.updates().into_iter().map(|p| p.model).collect();
        assert_eq!(updates, persisted, "{}", row.name);
        let expected = if row.switches {
            Some("default")
        } else {
            row.stored
        };
        assert_eq!(
            cell.lock().unwrap().chat.model.as_deref(),
            expected,
            "{}",
            row.name
        );
    }
}

#[tokio::test]
async fn reopening_after_use_cli_setting_spawns_on_the_cli_model() {
    let session = Arc::new(FakeSession::spawned());
    let cell = cell_with_chat(codex_chat(None), session);
    let manager = Harness::new(Setup::new(cell.clone()));
    manager
        .deps
        .settings
        .set("provider", "codex.defaultModel", "gpt-6-sol")
        .await
        .unwrap();
    manager
        .update_chat_config("c1", None, Some("default".into()), None, None)
        .await
        .unwrap();

    cell.lock().unwrap().session = None;
    let reopened = FakeSession::with_activity(false, None);
    manager.deps.set_session_to_return(reopened.clone());
    manager.lifecycle.start_chat("c1").await;

    let options = reopened.spawn_options.lock().unwrap().clone().unwrap();
    assert_eq!(options.model.as_deref(), Some("default"));
}
