//! The run journal is read once per version of the file, by one request at a time.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use super::*;
use std::io::Write as _;

fn take_read_bytes() -> usize {
    READ_BYTES.with(|read| read.replace(0))
}

fn entry(kind: &str, agent: &str, result: Option<&str>) -> String {
    let mut entry = serde_json::json!({"type":kind,"agentId":agent});
    if let Some(result) = result {
        entry["result"] = Value::String(result.into());
    }
    format!("{entry}\n")
}

#[tokio::test]
async fn a_journal_is_read_once_per_change() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("journal.jsonl");
    let mut file = std::fs::File::create(&path).unwrap();
    let long = "Synthetic finding. ".repeat(200);
    for index in 0..40 {
        let agent = format!("agent{index}");
        write!(
            file,
            "{}{}",
            entry("started", &agent, None),
            entry("result", &agent, Some(&long))
        )
        .unwrap();
    }
    take_read_bytes();
    let first = read_agent_journal(dir.path(), "agent3").await;
    assert_eq!(first.result, Some(Value::String(long.clone())));
    let whole = take_read_bytes();
    assert_eq!(whole as u64, std::fs::metadata(&path).unwrap().len());

    // Asked again, for any agent, with nothing new: nothing is read.
    assert_eq!(read_agent_journal(dir.path(), "agent3").await, first);
    assert!(
        read_agent_journal(dir.path(), "agent7")
            .await
            .result
            .is_some()
    );
    assert_eq!(take_read_bytes(), 0);

    write!(file, "{}", entry("started", "late", None)).unwrap();
    touch_later(&path);
    let late = read_agent_journal(dir.path(), "late").await;
    assert_eq!(
        late,
        AgentJournal {
            started: true,
            result: None
        }
    );
    assert_eq!(
        take_read_bytes() as u64,
        std::fs::metadata(&path).unwrap().len()
    );
    assert_eq!(read_agent_journal(dir.path(), "agent3").await, first);
    assert_eq!(take_read_bytes(), 0);
}

#[tokio::test]
async fn a_rewritten_journal_is_read_again_and_a_torn_entry_waits() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("journal.jsonl");
    std::fs::write(&path, entry("result", "abc", Some("first answer"))).unwrap();
    assert_eq!(
        read_agent_journal(dir.path(), "abc").await.result,
        Some(Value::String("first answer".into()))
    );
    let rewritten = format!(
        "{}{}",
        entry("started", "abc", None),
        entry("started", "xyz", None)
    );
    std::fs::write(&path, &rewritten).unwrap();
    assert_eq!(
        read_agent_journal(dir.path(), "abc").await,
        AgentJournal {
            started: true,
            result: None
        }
    );

    let result = entry("result", "xyz", Some("done"));
    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(&path)
        .unwrap();
    write!(file, "{}", &result[..12]).unwrap();
    assert_eq!(read_agent_journal(dir.path(), "xyz").await.result, None);
    write!(file, "{}", &result[12..]).unwrap();
    assert_eq!(
        read_agent_journal(dir.path(), "xyz").await.result,
        Some(Value::String("done".into()))
    );
}

/// Moves the file's mtime on, as a rewrite a moment later would, without
/// depending on the filesystem clock's granularity.
fn touch_later(path: &Path) {
    let file = std::fs::OpenOptions::new().write(true).open(path).unwrap();
    let modified = file.metadata().unwrap().modified().unwrap();
    file.set_modified(modified + std::time::Duration::from_secs(1))
        .unwrap();
}

#[tokio::test]
async fn a_same_size_rewrite_of_an_earlier_entry_is_read_again() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("journal.jsonl");
    let padding = entry("started", "pad", Some(&"x".repeat(200)));
    std::fs::write(
        &path,
        format!("{}{padding}", entry("result", "abc", Some("old"))),
    )
    .unwrap();
    assert_eq!(
        read_agent_journal(dir.path(), "abc").await.result,
        Some(Value::String("old".into()))
    );
    std::fs::write(
        &path,
        format!("{}{padding}", entry("result", "abc", Some("new"))),
    )
    .unwrap();
    touch_later(&path);
    assert_eq!(
        read_agent_journal(dir.path(), "abc").await.result,
        Some(Value::String("new".into()))
    );
}

#[tokio::test]
async fn a_rewrite_that_grows_past_the_old_end_is_read_again() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("journal.jsonl");
    let padding = entry("started", "pad", Some(&"x".repeat(200)));
    std::fs::write(
        &path,
        format!("{}{padding}", entry("result", "abc", Some("old"))),
    )
    .unwrap();
    read_agent_journal(dir.path(), "abc").await;
    // A restore writes the journal anew: same tail at the old end, more after it.
    std::fs::write(
        &path,
        format!(
            "{}{padding}{}",
            entry("result", "abc", Some("new")),
            entry("started", "late", None)
        ),
    )
    .unwrap();
    assert_eq!(
        read_agent_journal(dir.path(), "abc").await.result,
        Some(Value::String("new".into()))
    );
}

#[tokio::test]
async fn overlapping_requests_read_the_journal_once_and_keep_the_newest() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("journal.jsonl");
    let long = "Synthetic finding. ".repeat(200);
    let mut text = String::new();
    for index in 0..20 {
        text.push_str(&entry("result", &format!("agent{index}"), Some(&long)));
    }
    std::fs::write(&path, &text).unwrap();
    take_read_bytes();
    let (first, second) = tokio::join!(
        read_agent_journal(dir.path(), "agent1"),
        read_agent_journal(dir.path(), "agent2")
    );
    assert!(first.result.is_some() && second.result.is_some());
    assert_eq!(
        take_read_bytes(),
        text.len(),
        "the second request waits for the first and shares its parse"
    );

    // The cache holds the newest parse: a later entry is answered with no read.
    std::fs::write(&path, format!("{text}{}", entry("started", "late", None))).unwrap();
    touch_later(&path);
    assert!(read_agent_journal(dir.path(), "late").await.started);
    take_read_bytes();
    assert!(read_agent_journal(dir.path(), "late").await.started);
    assert_eq!(take_read_bytes(), 0);
}
