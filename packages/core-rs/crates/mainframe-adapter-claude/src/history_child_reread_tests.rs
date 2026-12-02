//! A live transcript is read once, then only what each append adds; any other
//! change to the file is read again from the start.

use super::*;
use std::io::Write;

fn synthetic_line(id: &str) -> String {
    serde_json::json!({"type":"assistant","uuid":id,"message":
        {"id":id,"content":[{"type":"text","text":"Synthetic child message"}]}})
    .to_string()
}

fn write_steps(file: &mut tempfile::NamedTempFile, steps: std::ops::Range<usize>) -> usize {
    let mut written = 0;
    for index in steps {
        let line = format!("{}\n", synthetic_line(&format!("step-{index}")));
        written += line.len();
        write!(file, "{line}").unwrap();
    }
    written
}

#[test]
fn a_growing_transcript_is_read_once_then_only_its_appends() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    write_steps(&mut file, 0..4000);
    let path = file.path().to_str().unwrap().to_owned();
    reader::take_read_bytes();
    assert_eq!(read(path.clone()).unwrap().len(), 4000);
    let whole = reader::take_read_bytes();
    assert!(whole as u64 >= file.as_file().metadata().unwrap().len());

    let appended = write_steps(&mut file, 4000..4001);
    let rows = read(path.clone()).unwrap();
    let after_append = reader::take_read_bytes();
    assert_eq!(rows.len(), 4001);
    assert_eq!(rows[4000].id, "step-4000");
    // The append, plus the window that tells it from a rewrite.
    assert!(
        after_append <= appended + 2 * reader::FINGERPRINT && after_append < whole / 2,
        "read {after_append} bytes for a {appended}-byte append of a {whole}-byte file"
    );

    // Appends larger than the window, then a small one: the window carried
    // across them still matches, so the small one reads only itself and the window.
    write_steps(&mut file, 4001..6000);
    assert_eq!(read(path.clone()).unwrap().len(), 6000);
    write_steps(&mut file, 6000..8000);
    assert_eq!(read(path.clone()).unwrap().len(), 8000);
    reader::take_read_bytes();
    let appended = write_steps(&mut file, 8000..8001);
    assert_eq!(read(path).unwrap()[8000].id, "step-8000");
    let after_append = reader::take_read_bytes();
    assert!(
        after_append <= appended + 2 * reader::FINGERPRINT,
        "read {after_append} bytes for a {appended}-byte append after large ones"
    );
}

#[test]
fn the_window_carries_across_an_append_larger_than_itself() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    write_steps(&mut file, 0..10);
    let path = file.path().to_str().unwrap().to_owned();
    assert_eq!(read(path.clone()).unwrap().len(), 10);
    // A small file read whole, then an append past the window, then a step.
    write_steps(&mut file, 10..3000);
    assert_eq!(read(path.clone()).unwrap().len(), 3000);
    reader::take_read_bytes();
    let appended = write_steps(&mut file, 3000..3001);
    assert_eq!(read(path).unwrap()[3000].id, "step-3000");
    let read = reader::take_read_bytes();
    assert!(
        read <= appended + 2 * reader::FINGERPRINT,
        "read {read} bytes for a {appended}-byte append"
    );
}

#[test]
fn an_append_updates_the_facts_of_rows_read_before_it() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    writeln!(
        file,
        "{}",
        serde_json::json!({"type":"assistant","uuid":"call-step","message":
        {"content":[{"type":"tool_use","id":"nested-call","name":"Agent","input":{}}]}})
    )
    .unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    let before = read(path.clone()).unwrap();
    let status = |rows: &Messages| {
        rows[0]
            .metadata
            .as_ref()
            .and_then(|meta| meta.get("subagentFacts"))
            .map(|facts| facts["nested-call"]["status"].clone())
    };
    assert_ne!(status(&before), Some(serde_json::json!("completed")));
    writeln!(file, "{}", serde_json::json!({"type":"user","uuid":"receipt",
        "toolUseResult":{"agentId":"inner","status":"completed"},
        "message":{"content":[{"type":"tool_result","tool_use_id":"nested-call","content":"done"}]}})).unwrap();
    assert_eq!(
        status(&read(path).unwrap()),
        Some(serde_json::json!("completed"))
    );
}

#[test]
fn a_rewritten_transcript_is_read_again_from_the_start() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    writeln!(file, "{}", synthetic_line("old-a")).unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    assert_eq!(read(path.clone()).unwrap()[0].id, "old-a");
    std::fs::write(
        &path,
        format!("{}\n{}\n", synthetic_line("new-a"), synthetic_line("new-b")),
    )
    .unwrap();
    let rows = read(path).unwrap();
    assert_eq!(
        rows.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
        ["new-a", "new-b"]
    );
}

#[test]
fn a_torn_last_line_is_read_once_it_is_whole() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    let line = synthetic_line("torn");
    writeln!(file, "{}", synthetic_line("whole")).unwrap();
    write!(file, "{}", &line[..20]).unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    assert_eq!(read(path.clone()).unwrap().len(), 1);
    writeln!(file, "{}", &line[20..]).unwrap();
    let rows = read(path).unwrap();
    assert_eq!(
        rows.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
        ["whole", "torn"]
    );
}

fn ids(rows: &Messages) -> Vec<&str> {
    rows.iter().map(|row| row.id.as_str()).collect()
}

/// Moves the file's mtime on, as a write a moment later would, without
/// depending on the filesystem clock's granularity.
fn touch_later(path: &str) {
    let file = std::fs::OpenOptions::new().write(true).open(path).unwrap();
    let modified = file.metadata().unwrap().modified().unwrap();
    file.set_modified(modified + std::time::Duration::from_secs(1))
        .unwrap();
}

#[test]
fn a_same_size_edit_of_an_earlier_record_is_read_again() {
    let file = tempfile::NamedTempFile::new().unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    let lines = |first: &str| format!("{}\n{}\n", synthetic_line(first), synthetic_line("s-1"));
    std::fs::write(&path, lines("old-0")).unwrap();
    assert_eq!(ids(&read(path.clone()).unwrap()), ["old-0", "s-1"]);
    std::fs::write(&path, lines("new-0")).unwrap();
    touch_later(&path);
    assert_eq!(ids(&read(path).unwrap()), ["new-0", "s-1"]);
}

#[test]
fn a_replaced_file_is_read_again_even_when_its_tail_matches() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("agent-x.jsonl");
    let tail = format!("{}\n", synthetic_line("s-1"));
    std::fs::write(&path, format!("{}\n{tail}", synthetic_line("old-0"))).unwrap();
    let path_text = path.to_str().unwrap().to_owned();
    assert_eq!(ids(&read(path_text.clone()).unwrap()), ["old-0", "s-1"]);
    // Written beside it and renamed over it: same bytes at the old end, more after.
    let next = dir.path().join("agent-x.next");
    std::fs::write(
        &next,
        format!(
            "{}\n{tail}{}\n",
            synthetic_line("new-0"),
            synthetic_line("s-2")
        ),
    )
    .unwrap();
    std::fs::rename(&next, &path).unwrap();
    assert_eq!(ids(&read(path_text).unwrap()), ["new-0", "s-1", "s-2"]);
}

#[test]
fn a_tombstoned_record_followed_by_appends_is_read_again() {
    let file = tempfile::NamedTempFile::new().unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    let names: Vec<String> = (0..200).map(|index| format!("s-{index:03}")).collect();
    // Records end in fields they share (here one sorted last), so the bytes
    // just before the old end read the same after the shift.
    let line = |name: &str| {
        serde_json::json!({"type":"assistant","uuid":name,"zz":"shared trailing field ".repeat(4),
            "message":{"id":name,"content":[{"type":"text","text":"Synthetic child message"}]}})
        .to_string()
    };
    let text = |names: &[String]| {
        names
            .iter()
            .map(|name| format!("{}\n", line(name)))
            .collect::<String>()
    };
    std::fs::write(&path, text(&names)).unwrap();
    assert_eq!(read(path.clone()).unwrap().len(), 200);
    // The CLI drops an orphaned record by writing the file again without it,
    // and the agent goes on appending: the file ends past the old end.
    let mut next: Vec<String> = names
        .iter()
        .filter(|name| *name != "s-005")
        .cloned()
        .collect();
    next.extend(["s-200".to_owned(), "s-201".to_owned()]);
    std::fs::write(&path, text(&next)).unwrap();
    let rows = read(path).unwrap();
    assert_eq!(
        ids(&rows),
        next.iter().map(String::as_str).collect::<Vec<_>>()
    );
}
