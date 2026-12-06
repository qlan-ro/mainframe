use super::*;

fn write_transcripts(directory: &Path) {
    for name in [
        "z.jsonl",
        "a.jsonl",
        "Zebra.jsonl",
        "parent.jsonl",
        "main.jsonl",
    ] {
        std::fs::write(directory.join(name), "{\"sessionId\":\"main\"}\n").unwrap();
    }
}

fn filenames(files: &DiscoveredFiles) -> Vec<&str> {
    files
        .all_files
        .iter()
        .map(|path| Path::new(path).file_name().unwrap().to_str().unwrap())
        .collect()
}

#[tokio::test]
async fn discovery_returns_primary_then_siblings_by_filename() {
    let directory = tempfile::tempdir().unwrap();
    write_transcripts(directory.path());
    let files =
        discover_session_jsonl_files_in_dir("main", directory.path().to_str().unwrap()).await;
    assert!(files.complete);
    assert_eq!(
        filenames(&files),
        [
            "main.jsonl",
            "Zebra.jsonl",
            "a.jsonl",
            "parent.jsonl",
            "z.jsonl"
        ]
    );
}

#[tokio::test]
async fn indexed_discovery_persists_siblings_by_filename() {
    let directory = tempfile::tempdir().unwrap();
    let cache = tempfile::tempdir().unwrap();
    write_transcripts(directory.path());
    let index = HistorySourceIndex::new(cache.path().into());
    let files =
        discover_indexed_files_in_dir("main", directory.path().to_str().unwrap(), Some(&index))
            .await;
    assert!(files.complete);
    assert_eq!(
        filenames(&files),
        [
            "main.jsonl",
            "Zebra.jsonl",
            "a.jsonl",
            "parent.jsonl",
            "z.jsonl"
        ]
    );

    let saved = std::fs::read_dir(cache.path())
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let persisted: Value = serde_json::from_slice(&std::fs::read(saved).unwrap()).unwrap();
    assert_eq!(
        persisted["order"],
        serde_json::json!([
            "Zebra.jsonl",
            "a.jsonl",
            "main.jsonl",
            "parent.jsonl",
            "z.jsonl"
        ])
    );
}
