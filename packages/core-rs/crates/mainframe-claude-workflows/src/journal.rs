//! A workflow run's `journal.jsonl`: `launched`, then per agent `started`
//! and `result` entries keyed by `agentId`. A live Agent tab asks for it on
//! every step the agent takes, so each run's journal is read once and then
//! only from where the last read stopped; a rewritten journal is read again.

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;

use mainframe_types::sync::LockExt as _;
use serde_json::Value;
use tokio::io::{AsyncReadExt as _, AsyncSeekExt as _};

/// Runs whose journals stay parsed; a chat shows a handful at a time.
const JOURNALS_KEPT: usize = 16;
/// Bytes kept from the end of the consumed part, to tell an append from a rewrite.
const FINGERPRINT: usize = 64;

static JOURNALS: LazyLock<Mutex<VecDeque<(PathBuf, Journal)>>> = LazyLock::new(Default::default);

/// What the run's journal says about one agent.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct AgentJournal {
    pub started: bool,
    pub result: Option<Value>,
}

#[derive(Default)]
struct Journal {
    len: u64,
    modified: Option<SystemTime>,
    /// Just past the last whole entry consumed.
    end: u64,
    last: Vec<u8>,
    agents: HashMap<String, AgentJournal>,
}

impl Journal {
    fn answer(&self, agent_id: &str) -> AgentJournal {
        self.agents.get(agent_id).cloned().unwrap_or_default()
    }

    /// Takes the whole lines of `bytes`, read from `end`, and a last line
    /// without a newline once it is a whole entry; a torn one waits.
    fn consume(&mut self, bytes: &[u8]) {
        let mut rest = bytes;
        while let Some(newline) = rest.iter().position(|&byte| byte == b'\n') {
            let (line, after) = rest.split_at(newline + 1);
            self.observe(&line[..newline]);
            self.commit(line);
            rest = after;
        }
        if !rest.is_empty() && self.observe(rest) {
            self.commit(rest);
        }
    }

    fn commit(&mut self, bytes: &[u8]) {
        self.end += bytes.len() as u64;
        self.last.extend_from_slice(bytes);
        let excess = self.last.len().saturating_sub(FINGERPRINT);
        self.last.drain(..excess);
    }

    /// Whether `line` was a whole entry.
    fn observe(&mut self, line: &[u8]) -> bool {
        let Ok(entry) = serde_json::from_slice::<Value>(line) else {
            return false;
        };
        let Some(agent_id) = entry.get("agentId").and_then(Value::as_str) else {
            return entry.is_object();
        };
        let journal = self.agents.entry(agent_id.to_owned()).or_default();
        match entry.get("type").and_then(Value::as_str) {
            Some("started") => journal.started = true,
            Some("result") => {
                journal.started = true;
                journal.result = entry
                    .get("result")
                    .filter(|value| !value.is_null())
                    .cloned();
            }
            _ => {}
        }
        true
    }
}

fn take(path: &Path) -> Option<Journal> {
    let mut journals = JOURNALS.lock_recover();
    let index = journals.iter().position(|(held, _)| held == path)?;
    journals.remove(index).map(|(_, journal)| journal)
}

fn keep(path: PathBuf, journal: Journal) {
    let mut journals = JOURNALS.lock_recover();
    journals.retain(|(held, _)| held != &path);
    journals.push_front((path, journal));
    journals.truncate(JOURNALS_KEPT);
}

async fn read_from(path: &Path, from: u64, len: Option<usize>) -> std::io::Result<Vec<u8>> {
    let mut file = tokio::fs::File::open(path).await?;
    file.seek(std::io::SeekFrom::Start(from)).await?;
    let mut bytes = Vec::new();
    match len {
        Some(len) => {
            bytes.resize(len, 0);
            file.read_exact(&mut bytes).await?;
        }
        None => {
            file.read_to_end(&mut bytes).await?;
        }
    }
    count_read(bytes.len());
    Ok(bytes)
}

/// Whether the file still holds what `journal` consumed: it was appended to.
async fn continues(path: &Path, journal: &Journal, len: u64) -> bool {
    let Some(from) = journal.end.checked_sub(journal.last.len() as u64) else {
        return false;
    };
    journal.end <= len
        && read_from(path, from, Some(journal.last.len()))
            .await
            .is_ok_and(|held| held == journal.last)
}

/// Reads the agent's entries from `journal.jsonl`; a missing or unreadable
/// journal says nothing.
pub async fn read_agent_journal(run_dir: &Path, agent_id: &str) -> AgentJournal {
    let path = run_dir.join("journal.jsonl");
    let held = take(&path);
    let metadata = match tokio::fs::metadata(&path).await {
        Ok(metadata) if metadata.is_file() => metadata,
        Ok(_) => return AgentJournal::default(),
        Err(err) => {
            if err.kind() != std::io::ErrorKind::NotFound {
                tracing::warn!(path = %path.display(), error = %err, "workflow journal unreadable");
            }
            return AgentJournal::default();
        }
    };
    let (len, modified) = (metadata.len(), metadata.modified().ok());
    let mut journal = match held {
        Some(held) if held.len == len && held.modified == modified => {
            let answer = held.answer(agent_id);
            keep(path, held);
            return answer;
        }
        Some(held) if continues(&path, &held, len).await => held,
        _ => Journal::default(),
    };
    match read_from(&path, journal.end, None).await {
        Ok(bytes) => journal.consume(&bytes),
        Err(err) => {
            tracing::warn!(path = %path.display(), error = %err, "workflow journal unreadable");
            return AgentJournal::default();
        }
    }
    (journal.len, journal.modified) = (len, modified);
    let answer = journal.answer(agent_id);
    keep(path, journal);
    answer
}

#[cfg(test)]
thread_local! {
    static READ_BYTES: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

fn count_read(_bytes: usize) {
    #[cfg(test)]
    READ_BYTES.with(|read| read.set(read.get() + _bytes));
}

#[cfg(test)]
#[path = "journal_tests.rs"]
mod tests;
