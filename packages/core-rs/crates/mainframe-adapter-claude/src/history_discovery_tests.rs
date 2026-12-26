use super::*;

#[tokio::test]
async fn discovery_returns_the_session_then_its_siblings_by_filename() {
    let mut siblings = ["z.jsonl", "Zebra.jsonl", "parent.jsonl", "a.jsonl"].map(str::to_owned);
    let sorted = ["Zebra.jsonl", "a.jsonl", "parent.jsonl", "z.jsonl"];
    sort_siblings(&mut siblings);
    assert_eq!(siblings, sorted);

    let (project, cache) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    for name in sorted.iter().chain(&["main.jsonl"]) {
        let path = project.path().join(name);
        std::fs::write(path, "{\"sessionId\":\"main\"}\n").unwrap();
    }
    let directory = project.path().to_str().unwrap();
    let index = HistorySourceIndex::new(cache.path().into());
    for index in [None, Some(&index)] {
        let files = discover_indexed_files_in_dir("main", directory, index).await;
        assert!(files.complete);
        let names = files
            .all_files
            .iter()
            .map(|path| Path::new(path).file_name().unwrap().to_str().unwrap());
        assert_eq!(
            names.collect::<Vec<_>>(),
            [&["main.jsonl"], &sorted[..]].concat()
        );
    }
}
