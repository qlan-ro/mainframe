use super::*;
use std::time::Duration;

fn msg(id: &str) -> ChatMessage {
    serde_json::from_value(serde_json::json!({
        "id": id, "chatId": "c1", "type": "user",
        "timestamp": "2026-10-02T00:00:00Z", "content": []
    }))
    .unwrap()
}

fn source_file(dir: &tempfile::TempDir, name: &str) -> PathBuf {
    let path = dir.path().join(name);
    std::fs::write(&path, name).unwrap();
    path
}

async fn fingerprint(dir: &tempfile::TempDir) -> HistoryFingerprint {
    HistoryFingerprint::compute(&[source_file(dir, "parent.jsonl")])
        .await
        .unwrap()
}

#[tokio::test]
async fn a_fingerprint_needs_every_source_and_ignores_their_order() {
    let dir = tempfile::tempdir().unwrap();
    let (a, b) = (source_file(&dir, "a.jsonl"), source_file(&dir, "b.jsonl"));
    let forward = HistoryFingerprint::compute(&[a.clone(), b.clone()]).await;
    assert!(forward.is_some());
    assert_eq!(forward, HistoryFingerprint::compute(&[b, a.clone()]).await);
    for sources in [vec![], vec![a, dir.path().join("missing.jsonl")]] {
        assert!(
            HistoryFingerprint::compute(&sources).await.is_none(),
            "{sources:?}"
        );
    }
}

#[tokio::test]
async fn an_older_format_and_a_changed_or_deleted_child_are_misses() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::new(dir.path().join("cache"));
    let fp = fingerprint(&dir).await;
    let older = HistoryFingerprint {
        format_version: 6,
        ..fp.clone()
    };
    cache.write("old", older, vec![msg("m1")]).await.unwrap();
    assert!(cache.read("old", &fp).await.is_none(), "older format");

    let child = source_file(&dir, "child.jsonl");
    let dependency = mainframe_adapter_api::HistoryDependency::capture(child.clone())
        .await
        .unwrap();
    let snapshot = Snapshot {
        fingerprint: fp.clone(),
        messages: Arc::new(vec![msg("m1")]),
        dependencies: vec![dependency],
        adapter_state: serde_json::Value::Null,
        history_files: None,
    };
    cache.write_snapshot("c1", snapshot).await.unwrap();
    assert_eq!(cache.read("c1", &fp).await, Some(vec![msg("m1")]));
    std::fs::write(&child, "child changed independently").unwrap();
    assert!(cache.read("c1", &fp).await.is_none(), "changed child");
    std::fs::remove_file(&child).unwrap();
    assert!(cache.read("c1", &fp).await.is_none(), "deleted child");
}

#[tokio::test]
async fn the_peek_finds_a_fingerprint_before_the_messages_and_inside_the_read_limit() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::new(dir.path().join("cache"));
    let fp = fingerprint(&dir).await;
    cache
        .write("c1", fp.clone(), vec![msg("m1")])
        .await
        .unwrap();
    let path = cache.snapshot_path("c1");
    let written = std::fs::read_to_string(&path).unwrap();
    let head = &written[..written.find(",\"messages\"").unwrap()];

    let json = serde_json::to_string(&fp).unwrap();
    let (big, small) = ("s".repeat(2 << 20), "s");
    let leading = |state: &str| format!(r#"{{"fingerprint":{json},"adapter_state":"{state}"}}"#);
    let trailing = |state: &str| format!(r#"{{"adapter_state":"{state}","fingerprint":{json}}}"#);
    for (case, text, found) in [
        (
            "nothing after the head parses",
            format!("{head}\u{1} not json"),
            true,
        ),
        ("leading, over the limit", leading(&big), true),
        ("trailing, inside the limit", trailing(small), true),
        ("trailing, over the limit", trailing(&big), false),
        (
            "after the messages",
            format!(r#"{{"messages":[],"fingerprint":{json}}}"#),
            false,
        ),
        ("not json", "not json".into(), false),
    ] {
        std::fs::write(&path, text).unwrap();
        let expected = found.then(|| fp.clone());
        assert_eq!(cache.peek_fingerprint("c1").await, expected, "{case}");
    }
    assert!(
        written.starts_with(r#"{"fingerprint":"#),
        "a snapshot is written fingerprint first"
    );
    assert_eq!(cache.peek_fingerprint("missing").await, None);
}

#[tokio::test]
async fn pruning_keeps_only_the_newest_snapshots_within_the_count_and_the_size() {
    // Every snapshot below takes the same number of bytes.
    let dir = tempfile::tempdir().unwrap();
    let fp = fingerprint(&dir).await;
    let probe = HistorySnapshotCache::new(dir.path().join("probe"));
    probe
        .write("newest", fp.clone(), vec![msg("newest")])
        .await
        .unwrap();
    let size = std::fs::metadata(probe.snapshot_path("newest"))
        .unwrap()
        .len();

    for (case, max_snapshots, max_bytes, kept) in [
        ("count", 2, u64::MAX, &["middle", "newest"][..]),
        ("size", 3, 2 * size, &["middle", "newest"][..]),
        ("newest over the size", 3, 1, &["newest"][..]),
    ] {
        let cache =
            HistorySnapshotCache::with_limits(dir.path().join(case), max_snapshots, max_bytes);
        for (index, id) in ["oldest", "middle", "newest"].into_iter().enumerate() {
            cache.write(id, fp.clone(), vec![msg(id)]).await.unwrap();
            std::fs::File::open(cache.snapshot_path(id))
                .unwrap()
                .set_times(
                    std::fs::FileTimes::new().set_modified(
                        std::time::UNIX_EPOCH + Duration::from_secs(100 + index as u64),
                    ),
                )
                .unwrap();
        }
        for id in ["oldest", "middle", "newest"] {
            let expected = kept.contains(&id).then(|| vec![msg(id)]);
            assert_eq!(cache.read(id, &fp).await, expected, "{case}: {id}");
        }
    }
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
            codex_home: None,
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
