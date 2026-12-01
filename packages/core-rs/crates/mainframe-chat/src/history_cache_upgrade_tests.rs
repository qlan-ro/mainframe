//! A snapshot written in an older format is never served.
use super::*;

#[tokio::test]
async fn a_snapshot_of_the_format_before_ended_tasks_is_a_miss() {
    let dir = tempfile::tempdir().unwrap();
    let cache = HistorySnapshotCache::new(dir.path().to_path_buf());
    let fp = HistoryFingerprint::compute(&[source_file(&dir, "a.jsonl", "x").await])
        .await
        .unwrap();
    // A snapshot written before notifications' ends were recorded: its rows
    // lack them, and its turn groups split a turn a notification came in.
    let older = HistoryFingerprint {
        format_version: 6,
        ..fp.clone()
    };
    cache.write("c1", older, vec![msg("m1")]).await.unwrap();
    assert!(cache.read("c1", &fp).await.is_none());
}
