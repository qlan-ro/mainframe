#[tokio::test]
async fn conflicts_use_registered_capabilities_and_keep_unknown_adapters_empty() {
    use axum::body::to_bytes;
    let ctx = AppCtx::test_ctx();
    let mut adapter = crate::chat_test_support::StubAdapter::new("third-provider", false);
    Arc::get_mut(&mut adapter).unwrap().conflicts = vec!["allowedTools".into()];
    ctx.core.adapter_registry.register(adapter);
    for (id, expected) in [
        ("third-provider", json!(["allowedTools"])),
        ("missing", json!([])),
    ] {
        let response = config_conflicts(State(ctx.clone()), Path(id.into())).await;
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["data"]["conflicts"], expected);
    }
}

use super::*;
#[test]
fn settings_write_refreshes_notification_snapshot() {
    let db = mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")).unwrap();
    let snapshot = std::sync::RwLock::new(Arc::new(
        mainframe_types::settings::NotificationConfig::default(),
    ));
    let patch =
        serde_json::from_value(json!({"notifications":{"chat":{"taskComplete":false}}})).unwrap();
    write_general_and_refresh(&db.settings, patch, |config| {
        *snapshot.write().unwrap() = Arc::new(config);
    })
    .unwrap();
    assert!(!snapshot.read().unwrap().chat.task_complete);
    assert!(snapshot.read().unwrap().chat.session_error);
}
