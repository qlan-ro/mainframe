use super::*;

#[tokio::test]
async fn an_account_without_neon_cannot_accidentally_run_another_model() {
    let fixture = Fixture::new();
    std::fs::write(fixture.root.path().join("unavailable"), "").unwrap();
    let session = fixture.session(false);
    let options = serde_json::from_value(json!({"model":"gemini-4-neon"})).unwrap();
    let error = session.spawn(Some(options), None).await.unwrap_err();
    assert!(
        error
            .to_string()
            .contains("unavailable for the signed-in ACP account")
    );
    assert!(!session.is_spawned());
}

#[tokio::test]
async fn google_lists_the_account_models_and_groups_their_efforts() {
    use mainframe_types::adapter::EffortLevel::{High, Low, Medium, Xhigh};
    let fixture = Fixture::new();
    let adapter = &fixture.adapter;
    let models = adapter.refresh_catalog(None).await.unwrap().unwrap();
    let ids: Vec<_> = models.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(ids, ["gemini-4-hydrogen", "gemini-4-carbon", "future"]);
    assert_eq!(models[0].label, "Gemini 4 Hydrogen");
    assert_eq!(
        models[0].supported_efforts,
        Some(vec![Low, Medium, High, Xhigh])
    );
    assert_eq!(models[1].supported_efforts, None);
    assert_eq!(models[2].label, "Future model");
    assert_eq!(adapter.catalog(), models);
}

#[tokio::test]
async fn a_grouped_model_uses_its_wire_value_and_confirms_each_thinking_level() {
    use mainframe_types::adapter::EffortLevel::{High, Low};
    let fixture = Fixture::new();
    fixture.adapter.refresh_catalog(None).await.unwrap();
    let session = fixture.session(false);
    let options = serde_json::from_value(json!({
        "model":"gemini-4-hydrogen",
        "tuning":{"effort":"low","fast":false,"adaptiveThinking":false,"ultracode":false}
    }))
    .unwrap();
    let info = session.spawn(Some(options), None).await.unwrap();
    assert_eq!(info.model.as_deref(), Some("gemini-4-hydrogen"));
    assert_eq!(session.effort().applied, Some(Some(Low)));
    for (level, accepted) in [("high", true), ("max", false)] {
        let tuning = serde_json::from_value(json!({
            "effort":level,"fast":false,"adaptiveThinking":false,"ultracode":false
        }))
        .unwrap();
        assert_eq!(session.apply_tuning(tuning).await.is_ok(), accepted);
        assert_eq!(session.effort().next, Some(Some(High)));
    }
    assert!(session.set_model("missing".into()).await.is_err());
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("gemini-4-hydrogen")
    );
    session.kill().await.unwrap();
}

#[tokio::test]
async fn a_chat_without_a_model_starts_at_a_level_the_session_model_offers() {
    use mainframe_types::adapter::EffortLevel::{High, Low};
    for (chosen, applied) in [("low", Low), ("max", High)] {
        let fixture = Fixture::new();
        let session = fixture.session(false);
        let options = serde_json::from_value(json!({
            "tuning":{"effort":chosen,"fast":false,"adaptiveThinking":false,"ultracode":false}
        }))
        .unwrap();
        session.spawn(Some(options), None).await.unwrap();
        assert_eq!(session.effort().applied, Some(Some(applied)), "{chosen}");
        session.kill().await.unwrap();
    }
}

#[tokio::test]
async fn the_detected_executable_outside_path_serves_models_chat_and_history() {
    let fixture = Fixture::new();
    let helper = fixture.root.path().join("Gemini.app/Contents/Helpers/agy");
    std::fs::create_dir_all(helper.parent().unwrap()).unwrap();
    std::fs::rename(fixture.root.path().join("agy"), &helper).unwrap();
    let session = fixture.session(true);
    let adapter = &fixture.adapter;
    let models = adapter
        .refresh_catalog(Some(helper.display().to_string()))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(models[0].id, "gemini-4-hydrogen");
    assert_eq!(
        adapter.get_version().await.unwrap().as_deref(),
        Some("1.5.5")
    );
    assert_eq!(session.load_history().await.unwrap().len(), 2);
    start(session.as_ref()).await;
    session.kill().await.unwrap();
}
