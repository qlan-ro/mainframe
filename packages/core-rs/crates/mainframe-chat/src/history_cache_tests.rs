use super::*;
use std::time::Duration;

fn msg(id: &str) -> ChatMessage {
    serde_json::from_value(serde_json::json!({
        "id": id, "chatId": "c1", "type": "user",
        "timestamp": "2026-10-02T00:00:00Z", "content": []
    }))
    .unwrap()
}

async fn source_file(dir: &tempfile::TempDir, name: &str, contents: &str) -> PathBuf {
    let path = dir.path().join(name);
    tokio::fs::write(&path, contents).await.unwrap();
    path
}

// ── fingerprint ───────────────────────────────────────────────────────────

#[tokio::test]
async fn fingerprint_is_none_for_no_sources() {
    assert!(HistoryFingerprint::compute(&[]).await.is_none());
}

#[tokio::test]
async fn fingerprint_is_none_when_a_source_is_missing() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("nope.jsonl");
    assert!(HistoryFingerprint::compute(&[missing]).await.is_none());
}

#[tokio::test]
async fn identical_sources_fingerprint_equal() {
    let dir = tempfile::tempdir().unwrap();
    let path = source_file(&dir, "a.jsonl", "line one").await;
    let fp1 = HistoryFingerprint::compute(std::slice::from_ref(&path))
        .await
        .unwrap();
    let fp2 = HistoryFingerprint::compute(&[path]).await.unwrap();
    assert_eq!(fp1, fp2);
}

#[tokio::test]
async fn a_changed_source_fingerprints_differently() {
    let dir = tempfile::tempdir().unwrap();
    let path = source_file(&dir, "a.jsonl", "line one").await;
    let before = HistoryFingerprint::compute(std::slice::from_ref(&path))
        .await
        .unwrap();
    // A different length always moves the fingerprint even on filesystems
    // with coarse mtime resolution.
    tokio::fs::write(&path, "line one, extended").await.unwrap();
    let after = HistoryFingerprint::compute(&[path]).await.unwrap();
    assert_ne!(before, after);
}

#[tokio::test]
async fn source_order_does_not_affect_the_fingerprint() {
    let dir = tempfile::tempdir().unwrap();
    let a = source_file(&dir, "a.jsonl", "a").await;
    let b = source_file(&dir, "b.jsonl", "b").await;
    let forward = HistoryFingerprint::compute(&[a.clone(), b.clone()])
        .await
        .unwrap();
    let backward = HistoryFingerprint::compute(&[b, a]).await.unwrap();
    assert_eq!(forward, backward);
}

// ── read/write (hit, miss, corrupt, mismatch) ────────────────────────────

#[tokio::test]
async fn a_chat_with_no_snapshot_file_is_a_miss() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::new(dir.path().to_path_buf());
    let fp = HistoryFingerprint::compute(&[source_file(&dir, "a.jsonl", "x").await])
        .await
        .unwrap();
    assert!(cache.read("missing-chat", &fp).await.is_none());
}

#[tokio::test]
async fn a_written_snapshot_is_a_hit_under_the_same_fingerprint() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::new(dir.path().to_path_buf());
    let fp = HistoryFingerprint::compute(&[source_file(&dir, "a.jsonl", "x").await])
        .await
        .unwrap();
    let messages = vec![msg("m1"), msg("m2")];
    cache
        .write("c1", fp.clone(), messages.clone())
        .await
        .unwrap();
    assert_eq!(cache.read("c1", &fp).await, Some(messages));
}

#[tokio::test]
async fn a_fingerprint_mismatch_is_a_miss() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::new(dir.path().to_path_buf());
    let source = source_file(&dir, "a.jsonl", "x").await;
    let written_fp = HistoryFingerprint::compute(std::slice::from_ref(&source))
        .await
        .unwrap();
    cache
        .write("c1", written_fp, vec![msg("m1")])
        .await
        .unwrap();

    tokio::fs::write(&source, "x, but changed").await.unwrap();
    let fresh_fp = HistoryFingerprint::compute(&[source]).await.unwrap();
    assert!(cache.read("c1", &fresh_fp).await.is_none());
}

#[tokio::test]
async fn a_corrupt_snapshot_file_is_a_miss_not_a_panic() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::new(dir.path().to_path_buf());
    let fp = HistoryFingerprint::compute(&[source_file(&dir, "a.jsonl", "x").await])
        .await
        .unwrap();
    tokio::fs::write(dir.path().join("c1.json"), b"not json at all")
        .await
        .unwrap();
    assert!(cache.read("c1", &fp).await.is_none());
}

#[tokio::test]
async fn write_in_background_eventually_lands_a_hit() {
    let dir = tempfile::tempdir().unwrap();
    let cache = Arc::new(HistorySnapshotCache::new(dir.path().to_path_buf()));
    let fp = HistoryFingerprint::compute(&[source_file(&dir, "a.jsonl", "x").await])
        .await
        .unwrap();
    cache.write_in_background(
        "c1".to_string(),
        Snapshot {
            fingerprint: fp.clone(),
            messages: vec![msg("m1")],
            dependencies: Vec::new(),
            adapter_state: serde_json::Value::Null,
            history_files: None,
        },
    );

    cache.flush().await;
    assert_eq!(cache.read("c1", &fp).await, Some(vec![msg("m1")]));
}

#[tokio::test]
async fn child_only_edits_and_deletions_invalidate_a_history_snapshot() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::new(dir.path().join("cache"));
    let parent = source_file(&dir, "parent.jsonl", "parent").await;
    let child = source_file(&dir, "child.jsonl", "child").await;
    let fp = HistoryFingerprint::compute(&[parent]).await.unwrap();
    let dependency = mainframe_adapter_api::HistoryDependency::capture(child.clone())
        .await
        .unwrap();
    cache
        .write_snapshot(
            "c1",
            Snapshot {
                fingerprint: fp.clone(),
                messages: vec![msg("m1")],
                dependencies: vec![dependency],
                adapter_state: serde_json::Value::Null,
                history_files: None,
            },
        )
        .await
        .unwrap();
    assert!(cache.read("c1", &fp).await.is_some());
    tokio::fs::write(&child, "child changed independently")
        .await
        .unwrap();
    assert!(cache.read("c1", &fp).await.is_none());
    tokio::fs::remove_file(&child).await.unwrap();
    assert!(cache.read("c1", &fp).await.is_none());
}

// ── pruning ───────────────────────────────────────────────────────────────

#[tokio::test]
async fn pruning_keeps_only_the_newest_snapshots_by_mtime() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::with_max_snapshots(dir.path().to_path_buf(), 2);
    let fp = HistoryFingerprint::compute(&[source_file(&dir, "a.jsonl", "x").await])
        .await
        .unwrap();

    for (index, id) in ["oldest", "middle", "newest"].into_iter().enumerate() {
        cache.write(id, fp.clone(), vec![msg(id)]).await.unwrap();
        std::fs::File::open(dir.path().join(format!("{id}.json")))
            .unwrap()
            .set_times(
                std::fs::FileTimes::new()
                    .set_modified(std::time::UNIX_EPOCH + Duration::from_secs(100 + index as u64)),
            )
            .unwrap();
    }

    assert!(cache.read("oldest", &fp).await.is_none());
    assert_eq!(cache.read("middle", &fp).await, Some(vec![msg("middle")]));
    assert_eq!(cache.read("newest", &fp).await, Some(vec![msg("newest")]));
}

#[tokio::test]
async fn claude_history_files_survive_cache_hits_and_appends() {
    use mainframe_adapter_api::Adapter;
    use mainframe_adapter_claude::adapter::ClaudeAdapter;
    use mainframe_types::adapter::SessionOptions;
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("session.jsonl");
    let plan = r#"{"type":"user","sessionId":"session","uuid":"u","message":{"role":"user","content":"hello"},"toolUseResult":{"plan":"text","filePath":"/p.md"}}"#;
    let skill = r#"{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Skill","input":{"skill":"example"}}]}}"#;
    std::fs::write(&source, format!("{plan}\n{skill}\n")).unwrap();
    let adapter = ClaudeAdapter::default();
    let session = || {
        adapter.create_session(SessionOptions {
            project_path: dir.path().to_string_lossy().into_owned(),
            chat_id: Some("session".into()),
            session_file_path: Some(source.to_string_lossy().into_owned()),
            mainframe_chat_id: "chat".into(),
            fork_source: None,
        })
    };
    let cache = Arc::new(HistorySnapshotCache::new(dir.path().join("cache")));
    for pass in 0..3 {
        if pass == 2 {
            std::fs::write(
                &source,
                format!(
                    "{plan}\n{skill}\n{plan}\n{}",
                    skill.replace("example", "second")
                ),
            )
            .unwrap();
        }
        let session = session();
        assert!(
            !cache
                .load("chat", session.as_ref(), Some("project"))
                .await
                .unwrap()
                .is_empty()
        );
        cache.flush().await;
        let files = session.take_history_files();
        assert!(
            files.is_some(),
            "pass {pass}: a hit restores the collected files, so the scan does not reread"
        );
        let files = session.scan_history_files(files).await.unwrap();
        assert_eq!(files.plans, vec!["/p.md"; if pass == 2 { 2 } else { 1 }]);
        assert_eq!(files.skills, session.extract_skill_files().await.unwrap());
        assert_eq!(files.skills.len(), if pass == 2 { 2 } else { 1 });
    }
}

#[tokio::test]
async fn a_snapshot_hit_hands_the_session_the_files_its_miss_collected() {
    use mainframe_adapter_api::AdapterSession as _;
    use mainframe_adapter_api::test_support::FakeSession;
    let dir = tempfile::tempdir().unwrap();
    let source = source_file(&dir, "a.jsonl", "x").await;
    let files = mainframe_adapter_api::CollectedHistoryFiles {
        plans: vec!["/plan.md".into()],
        skill_names: vec!["example".into()],
        sources: Some(Vec::new()),
    };
    let cache = Arc::new(HistorySnapshotCache::new(dir.path().join("cache")));
    let miss = FakeSession {
        history: vec![msg("m1")],
        history_sources: vec![source.clone()],
        history_files: std::sync::Mutex::new(Some(files.clone())),
        ..FakeSession::default()
    };
    cache.load("c1", &miss, Some("ctx")).await.unwrap();
    cache.flush().await;

    let hit = FakeSession {
        history_sources: vec![source],
        ..FakeSession::default()
    };
    assert_eq!(
        cache.load("c1", &hit, Some("ctx")).await.unwrap(),
        vec![msg("m1")]
    );
    assert_eq!(hit.peek_history_files(), Some(files));
}

#[path = "history_cache_upgrade_tests.rs"]
mod upgrade;
