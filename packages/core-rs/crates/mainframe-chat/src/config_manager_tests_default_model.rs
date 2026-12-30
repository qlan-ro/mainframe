use mainframe_types::settings_kv::SettingsKv as _;

use super::*;

const DEFAULT_KEY: &str = "codex.defaultModel";

fn codex_chat(model: Option<&str>) -> Chat {
    let mut chat = test_chat("c1");
    chat.adapter_id = "codex".into();
    chat.model = model.map(str::to_owned);
    chat
}

fn startable() -> Arc<FakeSession> {
    Arc::new(FakeSession {
        spawn_ok: true,
        set_model_ok: true,
        ..FakeSession::default()
    })
}

async fn start_codex(
    provider_default: Option<&str>,
) -> (Harness, Arc<Mutex<ActiveChat>>, Arc<FakeSession>) {
    let cell = Arc::new(Mutex::new(ActiveChat::new(codex_chat(None), None)));
    let manager = Harness::new(Setup::new(cell.clone()));
    if let Some(model) = provider_default {
        manager
            .deps
            .settings
            .set("provider", DEFAULT_KEY, model)
            .await
            .unwrap();
    }
    let session = startable();
    manager.deps.set_session_to_return(session.clone());
    manager.lifecycle.start_chat("c1").await;
    assert!(session.is_spawned());
    (manager, cell, session)
}

#[tokio::test]
async fn use_cli_setting_switches_off_a_provider_default_cleared_after_start() {
    let (manager, cell, session) = start_codex(Some("gpt-6-sol")).await;
    let spawned = session.spawn_options.lock().unwrap().clone().unwrap();
    assert_eq!(spawned.model.as_deref(), Some("gpt-6-sol"));
    manager
        .deps
        .settings
        .delete("provider", DEFAULT_KEY)
        .await
        .unwrap();

    manager
        .update_chat_config("c1", None, Some("default".into()), None, None)
        .await
        .unwrap();

    assert_eq!(*session.set_model_calls.lock().unwrap(), ["default"]);
    let persisted: Vec<_> = manager.updates().into_iter().map(|p| p.model).collect();
    assert_eq!(persisted, [Some("default".to_string())]);
    assert_eq!(cell.lock().unwrap().chat.model.as_deref(), Some("default"));

    manager
        .deps
        .settings
        .set("provider", DEFAULT_KEY, "gpt-6-sol")
        .await
        .unwrap();
    cell.lock().unwrap().session = None;
    let reopened = startable();
    manager.deps.set_session_to_return(reopened.clone());
    manager.lifecycle.start_chat("c1").await;
    let options = reopened.spawn_options.lock().unwrap().clone().unwrap();
    assert_eq!(options.model.as_deref(), Some("default"));
}

#[tokio::test]
async fn use_cli_setting_on_a_cli_model_records_the_choice_without_a_switch() {
    let (manager, cell, session) = start_codex(None).await;

    manager
        .update_chat_config("c1", None, Some("default".into()), None, None)
        .await
        .unwrap();

    assert!(session.set_model_calls.lock().unwrap().is_empty());
    let persisted: Vec<_> = manager.updates().into_iter().map(|p| p.model).collect();
    assert_eq!(persisted, [Some("default".to_string())]);
    assert_eq!(cell.lock().unwrap().chat.model.as_deref(), Some("default"));
}

#[tokio::test]
async fn default_aliases_against_a_stored_choice() {
    struct Row {
        name: &'static str,
        stored: Option<&'static str>,
        requested: Option<&'static str>,
        persisted: Option<&'static str>,
    }
    let rows = [
        Row {
            name: "repeated explicit default",
            stored: Some("default"),
            requested: Some("default"),
            persisted: None,
        },
        Row {
            name: "empty alias after an explicit default",
            stored: Some("default"),
            requested: Some(""),
            persisted: None,
        },
        Row {
            name: "patch without a model",
            stored: None,
            requested: None,
            persisted: None,
        },
        Row {
            name: "empty alias is stored as the default alias",
            stored: Some("m1"),
            requested: Some(""),
            persisted: Some("default"),
        },
    ];
    for row in rows {
        let session = Arc::new(FakeSession::spawned());
        let cell = cell_with_chat(codex_chat(row.stored), session.clone());
        let manager = Harness::new(Setup::new(cell.clone()));

        manager
            .update_chat_config("c1", None, row.requested.map(str::to_owned), None, None)
            .await
            .unwrap();

        let persisted: Vec<_> = manager.updates().into_iter().map(|p| p.model).collect();
        let expected: Vec<_> = row
            .persisted
            .map(|m| Some(m.to_string()))
            .into_iter()
            .collect();
        assert_eq!(persisted, expected, "{}", row.name);
        let calls: Vec<_> = row.persisted.map(str::to_owned).into_iter().collect();
        assert_eq!(
            *session.set_model_calls.lock().unwrap(),
            calls,
            "{}",
            row.name
        );
        let stored = row.persisted.or(row.stored);
        assert_eq!(
            cell.lock().unwrap().chat.model.as_deref(),
            stored,
            "{}",
            row.name
        );
    }
}

#[tokio::test]
async fn a_model_chosen_while_no_agent_runs_measures_the_context_against_its_window() {
    for (model, window) in [("haiku", 200_000), ("unlisted", 1_000_000)] {
        let mut chat = test_chat("c1");
        chat.last_context_total_tokens = Some(170_000);
        chat.last_context_max_tokens = Some(1_000_000);
        let cell = Arc::new(Mutex::new(ActiveChat::new(chat, None)));
        let manager = Harness::new(Setup::new(cell));
        let claude = serde_json::json!({
            "id": "claude", "name": "claude", "description": "", "installed": true,
            "models": [{"id": "haiku", "label": "Haiku", "contextWindow": 200_000}],
            "capabilities": {"planMode": true, "autoMode": true}
        });
        manager
            .deps
            .set_adapter_info(serde_json::from_value(claude).unwrap());

        manager
            .update_chat_config("c1", None, Some(model.into()), None, None)
            .await
            .unwrap();

        let events = manager.deps.events();
        let [mainframe_types::events::DaemonEvent::ChatUpdated { chat, .. }] = events.as_slice()
        else {
            panic!("{model}: expected one chat update, got {events:?}");
        };
        assert_eq!(chat.last_context_total_tokens, Some(170_000), "{model}");
        assert_eq!(chat.last_context_max_tokens, Some(window), "{model}");
        let stored = manager.updates()[0].last_context_max_tokens;
        assert_eq!(stored.unwrap_or(1_000_000), window, "{model}");
    }
}

#[tokio::test]
async fn a_live_model_switch_measures_the_context_again_after_its_tuning() {
    let session = Arc::new(FakeSession::spawned());
    let manager = Harness::new(Setup::new(cell_with(session.clone())));
    let tuning = mainframe_types::chat::ResolvedTuning {
        effort: None,
        fast: false,
        ultracode: false,
        adaptive_thinking: false,
    };
    *manager.deps.adapters.resolved_tuning.lock().unwrap() = Some(tuning);

    manager
        .update_chat_config("c1", None, Some("haiku".into()), None, None)
        .await
        .unwrap();

    assert_eq!(*session.context_usage_refreshes.lock().unwrap(), [1]);
}
