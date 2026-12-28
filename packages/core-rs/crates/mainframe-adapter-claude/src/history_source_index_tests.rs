use super::*;
use mainframe_adapter_api::transcript_lookup::share_folders;
use std::sync::atomic::Ordering;

async fn file(root: &Path, name: &str, session: &str) -> PathBuf {
    let path = root.join(name);
    tokio::fs::write(&path, format!("\n{{\"sessionId\":\"{session}\"}}\n"))
        .await
        .unwrap();
    tokio::fs::canonicalize(path).await.unwrap()
}

async fn related(index: &HistorySourceIndex, folder: &Path, session: &str) -> Vec<String> {
    let (files, complete) = index.related_files(folder, session).await;
    assert!(complete);
    files
}

#[tokio::test]
async fn a_request_for_many_sessions_shares_one_listing_and_the_next_sees_what_changed() {
    let root = tempfile::tempdir().unwrap();
    let cache = tempfile::tempdir().unwrap();
    let index = HistorySourceIndex::new(cache.path().into());
    file(root.path(), "one.jsonl", "one").await;
    file(root.path(), "two.jsonl", "two").await;
    let request = || async {
        let one = related(&index, root.path(), "one").await.len();
        file(root.path(), "late.jsonl", "two").await;
        (one, related(&index, root.path(), "two").await.len())
    };
    assert_eq!(share_folders(request()).await, (1, 1));
    assert_eq!(share_folders(request()).await, (1, 2));
    assert_eq!(request().await, (1, 2));
}

#[tokio::test]
async fn a_restarted_index_does_not_reopen_unchanged_headers() {
    let root = tempfile::tempdir().unwrap();
    let cache = tempfile::tempdir().unwrap();
    let legacy = file(root.path(), "legacy.jsonl", "wanted").await;
    file(root.path(), "unrelated.jsonl", "other").await;
    let first = HistorySourceIndex::new(cache.path().into());
    assert_eq!(
        related(&first, root.path(), "wanted").await,
        vec![legacy.clone().to_string_lossy().into_owned()]
    );
    assert_eq!(first.header_reads.load(Ordering::Relaxed), 2);
    let second = HistorySourceIndex::new(cache.path().into());
    assert_eq!(
        related(&second, root.path(), "wanted").await,
        vec![legacy.to_string_lossy().into_owned()]
    );
    assert_eq!(second.header_reads.load(Ordering::Relaxed), 0);
}

#[tokio::test]
async fn new_changed_removed_and_replaced_files_update_membership() {
    let root = tempfile::tempdir().unwrap();
    let cache = tempfile::tempdir().unwrap();
    let index = HistorySourceIndex::new(cache.path().into());
    let old = file(root.path(), "old.jsonl", "other").await;
    assert!(related(&index, root.path(), "wanted").await.is_empty());
    tokio::fs::write(&old, "{\"sessionId\":\"wanted\"}\n")
        .await
        .unwrap();
    assert_eq!(related(&index, root.path(), "wanted").await.len(), 1);
    let new = file(root.path(), "new.jsonl", "wanted").await;
    assert_eq!(related(&index, root.path(), "wanted").await.len(), 2);
    tokio::fs::remove_file(old).await.unwrap();
    assert_eq!(
        related(&index, root.path(), "wanted").await,
        vec![new.to_string_lossy().into_owned()]
    );
}

#[tokio::test]
async fn an_index_for_another_directory_cannot_supply_membership() {
    let one = tempfile::tempdir().unwrap();
    let two = tempfile::tempdir().unwrap();
    let cache = tempfile::tempdir().unwrap();
    file(one.path(), "same.jsonl", "wanted").await;
    file(two.path(), "same.jsonl", "other").await;
    let index = HistorySourceIndex::new(cache.path().into());
    assert_eq!(related(&index, one.path(), "wanted").await.len(), 1);
    assert!(related(&index, two.path(), "wanted").await.is_empty());
}

#[tokio::test]
async fn corrupt_index_and_unwritable_cache_fall_back_to_actual_headers() {
    let root = tempfile::tempdir().unwrap();
    let cache = tempfile::tempdir().unwrap();
    file(root.path(), "related.jsonl", "wanted").await;
    let index = HistorySourceIndex::new(cache.path().into());
    related(&index, root.path(), "wanted").await;
    let mut entries = tokio::fs::read_dir(cache.path()).await.unwrap();
    let path = entries.next_entry().await.unwrap().unwrap().path();
    tokio::fs::write(path, "corrupt").await.unwrap();
    assert_eq!(related(&index, root.path(), "wanted").await.len(), 1);
    let cache_file = file(root.path(), "not-a-directory", "other").await;
    let unavailable = HistorySourceIndex::new(cache_file);
    assert_eq!(related(&unavailable, root.path(), "wanted").await.len(), 1);
}

#[tokio::test]
async fn indexed_loading_reads_parent_siblings_and_preserves_subagent_discovery() {
    let root = tempfile::tempdir().unwrap();
    let cache = tempfile::tempdir().unwrap();
    for (name, id) in [("wanted.jsonl", "one"), ("legacy.jsonl", "two")] {
        let entry = serde_json::json!({"sessionId":"wanted","uuid":id,"type":"assistant",
            "timestamp":"2026-10-24T00:00:00Z","message":{"id":id,"role":"assistant",
            "content":[{"type":"text","text":id}]}});
        tokio::fs::write(root.path().join(name), format!("{entry}\n"))
            .await
            .unwrap();
    }
    file(root.path(), "unrelated.jsonl", "other").await;
    let index = HistorySourceIndex::new(cache.path().into());
    let path = root.path().to_str().unwrap();
    let expected = crate::history::load_history_in_dir("wanted", path)
        .await
        .unwrap();
    let actual = crate::history::load_history_in_dir_with_index("wanted", path, Some(&index))
        .await
        .unwrap();
    assert_eq!(actual.len(), 2);
    assert_eq!(actual, expected);
    let subagents = root.path().join("wanted/subagents");
    tokio::fs::create_dir_all(&subagents).await.unwrap();
    file(&subagents, "agent.jsonl", "wanted").await;
    let discovered = crate::history::history_discovery::discover_indexed_files_in_dir(
        "wanted",
        path,
        Some(&index),
    )
    .await;
    assert!(discovered.complete);
    assert_eq!(discovered.all_files.len(), 3);
    assert_eq!(discovered.subagent_files.len(), 1);
}

#[tokio::test]
async fn unreadable_header_evidence_disables_snapshot_fingerprinting() {
    let root = tempfile::tempdir().unwrap();
    let cache = tempfile::tempdir().unwrap();
    file(root.path(), "wanted.jsonl", "wanted").await;
    tokio::fs::write(root.path().join("unknown.jsonl"), [255, 254])
        .await
        .unwrap();
    let index = HistorySourceIndex::new(cache.path().into());
    let discovered = crate::history::history_discovery::discover_indexed_files_in_dir(
        "wanted",
        root.path().to_str().unwrap(),
        Some(&index),
    )
    .await;
    assert!(!discovered.complete);
}
