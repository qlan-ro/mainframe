use super::*;
use std::io::Write;

#[test]
fn incremental_reader_resumes_after_invalid_utf8() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("child.jsonl");
    std::fs::write(&path, b"first\n\xff\nsecond\n").unwrap();
    let path = path.to_str().unwrap();

    let mut rows = Vec::new();
    let first = visit_lines_from(path, 0, |row| rows.push(row.to_owned())).unwrap();
    assert_eq!(rows, ["first", "second"]);
    std::fs::OpenOptions::new()
        .append(true)
        .open(path)
        .unwrap()
        .write_all(b"third\n")
        .unwrap();

    assert!(continues(path, first.end, &first.last));
    rows.clear();
    visit_lines_from(path, first.end, |row| rows.push(row.to_owned())).unwrap();
    assert_eq!(rows, ["third"]);
}
