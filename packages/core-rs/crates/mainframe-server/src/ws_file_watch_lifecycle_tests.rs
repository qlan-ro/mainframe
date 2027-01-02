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

#[tokio::test]
async fn editor_disk_acknowledges_missing_files_and_tracks_their_return() {
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().to_str().unwrap();
    let path = validate_relative(base, "gone/file").await.unwrap();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let svc = FileWatcherService::new(move |event| {
        let _ = tx.send(event);
    });
    let mut state = WsFileWatch::default();
    let (_, key) = state
        .subscribe("gone/file", &path, &svc, None, None)
        .await
        .unwrap();
    std::fs::create_dir(dir.path().join("gone")).unwrap();
    std::fs::write(&path, "back").unwrap();
    let event = tokio::time::timeout(std::time::Duration::from_secs(5), rx.recv())
        .await
        .unwrap();
    assert!(
        matches!(event,Some(mainframe_types::events::DaemonEvent::FileChanged{path}) if path==key)
    );
}

#[cfg(unix)]
#[tokio::test]
async fn editor_disk_tracks_a_link_and_its_new_target() {
    use std::os::unix::fs::symlink;
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().to_str().unwrap();
    let link = dir.path().join("link");
    let second = dir.path().join("second");
    std::fs::write(dir.path().join("first"), "a").unwrap();
    std::fs::write(&second, "b").unwrap();
    symlink("first", &link).unwrap();
    let path = validate_relative(base, "link").await.unwrap();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let svc = FileWatcherService::new(move |event| {
        let _ = tx.send(event);
    });
    let mut state = WsFileWatch::default();
    state
        .subscribe("link", &path, &svc, None, None)
        .await
        .unwrap();
    std::fs::remove_file(link.clone()).unwrap();
    symlink("second", &link).unwrap();
    let wait = std::time::Duration::from_secs(5);
    assert!(tokio::time::timeout(wait, rx.recv()).await.is_ok());
    std::fs::write(&second, "updated").unwrap();
    assert!(tokio::time::timeout(wait, rx.recv()).await.is_ok());
}

#[tokio::test]
async fn editor_disk_reconnects_with_a_file_in_place_of_the_parent() {
    reconnect_after_replacement(true).await;
}

#[tokio::test]
async fn editor_disk_reconnects_with_a_directory_in_place_of_the_file() {
    reconnect_after_replacement(false).await;
}

async fn reconnect_after_replacement(parent: bool) {
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().to_str().unwrap();
    let folder = dir.path().join("folder");
    let file = folder.join("note");
    if parent {
        std::fs::write(&folder, "temporary").unwrap();
    } else {
        std::fs::create_dir_all(&file).unwrap();
    }
    let path = validate_relative(base, "folder/note").await.unwrap();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let svc = FileWatcherService::new(move |event| {
        let _ = tx.send(event);
    });
    let mut state = WsFileWatch::default();
    let (_, key) = state
        .subscribe("folder/note", &path, &svc, None, None)
        .await
        .unwrap();
    if parent {
        std::fs::remove_file(&folder).unwrap();
        std::fs::create_dir(&folder).unwrap();
    } else {
        std::fs::remove_dir(&file).unwrap();
    }
    std::fs::write(&file, "restored").unwrap();
    let event = tokio::time::timeout(std::time::Duration::from_secs(5), rx.recv())
        .await
        .unwrap();
    assert!(
        matches!(event, Some(mainframe_types::events::DaemonEvent::FileChanged{path}) if path==key)
    );
    state.unsubscribe_all(&svc);
    std::fs::write(&file, "again").unwrap();
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(1500), rx.recv())
            .await
            .is_err()
    );
}

#[tokio::test]
async fn editor_disk_rejects_blocked_paths_outside_the_project() {
    let dir = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    let base = dir.path().to_str().unwrap();
    let file = outside.path().join("block");
    std::fs::write(&file, "temporary").unwrap();
    std::os::unix::fs::symlink(&file, dir.path().join("link")).unwrap();
    std::fs::write(dir.path().join("inside"), "temporary").unwrap();
    for path in ["link/note", "inside/../../note"] {
        assert!(validate_relative(base, path).await.is_none());
    }
}
