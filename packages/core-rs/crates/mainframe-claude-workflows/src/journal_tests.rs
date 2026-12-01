//! The run journal is read once, then only as it grows.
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
async fn a_growing_journal_is_read_once_then_only_its_appends() {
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

    // Asked again with nothing new: nothing is read.
    assert_eq!(read_agent_journal(dir.path(), "agent3").await, first);
    assert_eq!(take_read_bytes(), 0);

    let appended = entry("started", "late", None);
    write!(file, "{appended}").unwrap();
    let late = read_agent_journal(dir.path(), "late").await;
    assert_eq!(
        late,
        AgentJournal {
            started: true,
            result: None
        }
    );
    let read = take_read_bytes();
    assert!(
        read <= appended.len() + FINGERPRINT,
        "read {read} bytes of a {whole}-byte journal for a {}-byte append",
        appended.len()
    );
    assert_eq!(read_agent_journal(dir.path(), "agent3").await, first);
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
