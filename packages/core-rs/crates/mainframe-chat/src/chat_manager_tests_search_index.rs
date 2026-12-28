use super::*;

#[tokio::test]
async fn deleting_a_session_removes_its_private_search_index() {
    let dir = tempfile::tempdir().unwrap();
    let (_, manager, _) = cold_manager(&dir).await;
    let path = dir.path().join("cache/search/c1.idx");
    let rows = manager
        .index_conversation("c1", |rows| rows.len())
        .await
        .unwrap();
    assert_eq!(rows, 1);
    assert!(path.exists());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(path.metadata().unwrap().permissions().mode() & 0o777, 0o600);
    }
    assert!(manager.delete_chat("c1", async {}).await.unwrap());
    assert!(!path.exists());
}

async fn indexed(manager: &ChatManager, deps: &FakeDeps) -> usize {
    let rows = manager.index_conversation("c1", |rows| rows.len()).await;
    assert_eq!(rows.unwrap(), 1);
    deps.adapters.history_loads.load(Ordering::SeqCst)
}

#[tokio::test]
async fn an_app_update_keeps_the_search_index_and_a_new_format_rebuilds_it() {
    let dir = tempfile::tempdir().unwrap();
    let (deps, manager, _) = cold_manager(&dir).await;
    let path = dir.path().join("cache/search/c1.idx");
    assert_eq!(indexed(&manager, &deps).await, 1);
    let edit = |change: fn(&mut serde_json::Value)| {
        let mut entry = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        change(&mut entry);
        std::fs::write(&path, entry.to_string()).unwrap();
    };
    edit(|entry| entry["validation"]["fingerprint"]["daemon_version"] = "0.1.0".into());
    assert_eq!(indexed(&manager, &deps).await, 1);
    edit(|entry| entry["format"] = 0.into());
    assert_eq!(indexed(&manager, &deps).await, 2);
}

#[tokio::test]
async fn the_index_of_a_session_that_is_gone_is_removed() {
    let dir = tempfile::tempdir().unwrap();
    let (deps, manager, _) = cold_manager(&dir).await;
    let search = dir.path().join("cache/search");
    std::fs::create_dir_all(&search).unwrap();
    std::fs::write(search.join("gone.idx"), "{}").unwrap();
    indexed(&manager, &deps).await;
    assert!(!search.join("gone.idx").exists());
    assert!(search.join("c1.idx").exists());
}
