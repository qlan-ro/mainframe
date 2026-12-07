use super::*;

#[tokio::test]
async fn aliases_hold_one_service_watch_until_the_last_key_is_removed() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("file");
    std::fs::write(&file, "").unwrap();
    let path = file.to_str().unwrap();
    let svc = FileWatcherService::new(|_| {});
    let mut state = WsFileWatch::default();

    let (_, resolved) = state
        .subscribe("file", path, &svc, Some("project"), None)
        .await
        .unwrap();
    state
        .subscribe("./file", path, &svc, Some("project"), None)
        .await
        .unwrap();
    state.unsubscribe("file", &svc, Some("project"), None);
    assert!(state.file_subscriptions.contains(&resolved));
    state.unsubscribe("./file", &svc, Some("project"), None);
    assert!(state.file_subscriptions.is_empty());
}

#[tokio::test]
async fn replacing_a_key_releases_its_old_watch() {
    let dir = tempfile::tempdir().unwrap();
    let svc = FileWatcherService::new(|_| {});
    let mut state = WsFileWatch::default();
    for file in ["first", "second"] {
        let path = dir.path().join(file);
        std::fs::write(&path, "").unwrap();
        state
            .subscribe("file", path.to_str().unwrap(), &svc, None, None)
            .await
            .unwrap();
    }
    assert_eq!(state.file_subscriptions.len(), 1);
}
