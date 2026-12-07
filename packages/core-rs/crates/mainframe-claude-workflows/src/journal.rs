//! A workflow run's `journal.jsonl`: `launched`, then per agent `started`
//! and `result` entries keyed by `agentId`. A live Agent tab asks for it on
//! every step the agent takes, but the journal changes only when an agent
//! starts or finishes, so each run's parse is kept until the file's stamp
//! moves. A changed journal is read again whole: the CLI appends to it, but it
//! also writes it anew when it restores a run, so no part of an earlier read
//! can be trusted once the file changed. One request at a time refreshes a
//! run's journal; the others wait for it and share its parse.

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::SystemTime;

use mainframe_types::sync::LockExt as _;
use serde_json::Value;

/// Runs whose journals stay parsed; a chat shows a handful at a time.
const JOURNALS_KEPT: usize = 16;

type Slot = Arc<tokio::sync::Mutex<Option<Journal>>>;

static JOURNALS: LazyLock<Mutex<VecDeque<(PathBuf, Slot)>>> = LazyLock::new(Default::default);

/// What the run's journal says about one agent.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct AgentJournal {
    pub started: bool,
    pub result: Option<Value>,
}

/// What identifies one version of the file: a rewrite in place moves its
/// length or mtime, and a replacement moves its inode.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Stamp {
    len: u64,
    modified: Option<SystemTime>,
    inode: Option<(u64, u64)>,
}

impl Stamp {
    fn of(metadata: &std::fs::Metadata) -> Self {
        #[cfg(unix)]
        let inode = {
            use std::os::unix::fs::MetadataExt as _;
            Some((metadata.dev(), metadata.ino()))
        };
        #[cfg(not(unix))]
        let inode = None;
        Self {
            len: metadata.len(),
            modified: metadata.modified().ok(),
            inode,
        }
    }
}

struct Journal {
    stamp: Stamp,
    agents: HashMap<String, AgentJournal>,
}

/// Parses whole entries; a last line without a newline counts once it is a
/// whole entry, and a torn one is left for the read after the next write.
fn parse(bytes: &[u8]) -> HashMap<String, AgentJournal> {
    let mut agents = HashMap::<String, AgentJournal>::new();
    for line in bytes.split(|&byte| byte == b'\n') {
        let Ok(entry) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        let Some(agent_id) = entry.get("agentId").and_then(Value::as_str) else {
            continue;
        };
        let journal = agents.entry(agent_id.to_owned()).or_default();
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
    }
    agents
}

/// The run's slot, most recently used first; a slot evicted while a request
/// holds it only stops being shared.
fn slot(path: &Path) -> Slot {
    let mut journals = JOURNALS.lock_recover();
    let slot = match journals.iter().position(|(held, _)| held == path) {
        Some(index) => journals.remove(index).map(|(_, slot)| slot),
        None => None,
    }
    .unwrap_or_default();
    journals.push_front((path.to_owned(), Arc::clone(&slot)));
    journals.truncate(JOURNALS_KEPT);
    slot
}

fn unreadable(path: &Path, err: &std::io::Error) {
    if err.kind() != std::io::ErrorKind::NotFound {
        tracing::warn!(path = %path.display(), error = %err, "workflow journal unreadable");
    }
}

/// Reads the agent's entries from `journal.jsonl`; a missing or unreadable
/// journal says nothing.
pub async fn read_agent_journal(run_dir: &Path, agent_id: &str) -> AgentJournal {
    match try_read_agent_journal(run_dir, agent_id).await {
        Ok(journal) => journal,
        Err(err) => {
            unreadable(&run_dir.join("journal.jsonl"), &err);
            AgentJournal::default()
        }
    }
}

pub(crate) async fn try_read_agent_journal(
    run_dir: &Path,
    agent_id: &str,
) -> std::io::Result<AgentJournal> {
    let path = run_dir.join("journal.jsonl");
    let slot = slot(&path);
    let mut held = slot.lock().await;
    let stamp = match tokio::fs::metadata(&path).await {
        Ok(metadata) if metadata.is_file() => Stamp::of(&metadata),
        Ok(_) => return Ok(AgentJournal::default()),
        Err(err) => {
            *held = None;
            return missing_journal(err);
        }
    };
    if held.as_ref().is_none_or(|journal| journal.stamp != stamp) {
        let bytes = match tokio::fs::read(&path).await {
            Ok(bytes) => bytes,
            Err(err) => {
                *held = None;
                return missing_journal(err);
            }
        };
        count_read(bytes.len());
        *held = Some(Journal {
            stamp,
            agents: parse(&bytes),
        });
    }
    Ok(held
        .as_ref()
        .and_then(|journal| journal.agents.get(agent_id).cloned())
        .unwrap_or_default())
}

fn missing_journal(err: std::io::Error) -> std::io::Result<AgentJournal> {
    if err.kind() == std::io::ErrorKind::NotFound {
        Ok(AgentJournal::default())
    } else {
        Err(err)
    }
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
