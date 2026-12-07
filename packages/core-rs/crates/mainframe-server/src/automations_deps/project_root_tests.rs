use super::*;

#[tokio::test]
async fn stale_project_id_cannot_fall_back_to_another_project() {
    let ctx = crate::AppCtx::test_ctx();
    let project = ctx
        .core
        .db
        .call(|db| db.projects.create("/other", None))
        .await
        .unwrap();
    let registry = DbProjectRegistry::new(ctx.core.db.clone());
    assert_eq!(
        registry.resolve_project_root(None).await.unwrap(),
        project.path
    );
    assert!(
        registry
            .resolve_project_root(Some("missing"))
            .await
            .is_err()
    );
}

#[tokio::test]
async fn dropping_event_source_releases_the_daemon_receiver() {
    let (tx, _) = broadcast::channel(16);
    let source = DaemonEventSource::spawn(tx.subscribe());
    assert_eq!(tx.receiver_count(), 1);
    drop(source);
    mainframe_runtime::test_support::poll_until(
        std::time::Duration::from_secs(2),
        std::time::Duration::from_millis(5),
        async || tx.receiver_count() == 0,
    )
    .await
    .unwrap();
}
