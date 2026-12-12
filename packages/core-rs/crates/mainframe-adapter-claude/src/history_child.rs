use super::*;
use std::collections::VecDeque;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::{Arc, LazyLock, Mutex};

use mainframe_adapter_api::AdapterError;
use mainframe_types::sync::LockExt as _;

#[path = "history_child_cache.rs"]
mod cache;
use cache::{ChildEntry, Messages, Stamp};

static PARSE_LOCKS: [Mutex<()>; 16] = [const { Mutex::new(()) }; 16];
static CALLS: LazyLock<Mutex<VecDeque<Arc<CallMemo>>>> = LazyLock::new(Default::default);
const CALL_MEMOS: usize = 8;

/// Which agent each Agent call of a parent transcript started, keyed by the
/// parent files' stamps, so a tool-call id resolves with one scan of the parent
/// instead of one per page, lazy image and expand.
struct CallMemo {
    stamps: Vec<(String, Option<Stamp>)>,
    /// Native agent id to the tool call that started it.
    agents: HashMap<String, String>,
}

pub(crate) fn load(discovered: DiscoveredFiles, id: &str) -> Result<Messages, AdapterError> {
    let path = resolve(&discovered, id)?;
    read_child(path, Some(&discovered))
}

/// `id` is the native agent id the parent's facts carry, which names the file
/// directly. A tool-call id (from a history cached before the facts carried the
/// agent id) still resolves through the parent's agent mapping, scanned once per
/// version of the parent files.
fn resolve(discovered: &DiscoveredFiles, id: &str) -> Result<String, AdapterError> {
    let children = &discovered.subagent_files;
    if id.is_empty() {
        return Err(unavailable());
    }
    if let Some(path) = children.iter().find(|file| agent_id(file) == Some(id)) {
        return Ok(path.clone());
    }
    let memo = parent_agents(discovered.parent_files());
    // An agent the parent names whose file is gone: no call id can match it.
    if memo.agents.contains_key(id) {
        return Err(unavailable());
    }
    memo.agents
        .iter()
        .filter(|(_, call)| call.as_str() == id)
        .find_map(|(agent, _)| children.iter().find(|file| agent_id(file) == Some(agent)))
        .cloned()
        .ok_or_else(unavailable)
}

fn fork_launch(files: &DiscoveredFiles, agent: &str) -> Option<String> {
    let root = parent_agents(files.parent_files());
    if let Some(call) = root.agents.get(agent) {
        return Some(call.clone());
    }

    // A nested fork's receipt lives in the transcript of the agent that launched it.
    let mut remaining: HashMap<_, _> = files
        .subagent_files
        .iter()
        .filter_map(|path| Some((agent_id(path)?, path)))
        .collect();
    let mut pending = Vec::new();
    let mut parent = root;
    loop {
        pending.extend(
            parent
                .agents
                .keys()
                .filter_map(|id| remaining.remove(id.as_str())),
        );
        parent = parent_agents(std::iter::once(pending.pop()?));
        if let Some(call) = parent.agents.get(agent) {
            return Some(call.clone());
        }
    }
}

fn parent_agents<'a>(files: impl Iterator<Item = &'a String>) -> Arc<CallMemo> {
    let stamps: Vec<_> = files
        .map(|path| (path.clone(), Stamp::read(Path::new(path)).ok()))
        .collect();
    let mut memos = CALLS.lock_recover();
    if let Some(index) = memos.iter().position(|memo| memo.stamps == stamps)
        && let Some(memo) = memos.remove(index)
    {
        memos.push_front(Arc::clone(&memo));
        return memo;
    }
    drop(memos);
    let mut agents = HashMap::new();
    for (source, _) in &stamps {
        // An unreadable parent file names no agents; the others still resolve.
        /* expected */
        let _ = visit_lines(source, |line| {
            if line.contains("\"agentId\"")
                && let Ok(entry) = serde_json::from_str(line)
            {
                capture_agent_id_mapping(&entry, &mut agents);
            }
        });
    }
    let memo = Arc::new(CallMemo { stamps, agents });
    let mut memos = CALLS.lock_recover();
    // One memo per parent: a newer version of the same parent replaces the old one.
    let parent = memo.stamps.first().map(|(path, _)| path);
    memos.retain(|other| other.stamps.first().map(|(path, _)| path) != parent);
    memos.push_front(Arc::clone(&memo));
    memos.truncate(CALL_MEMOS);
    memo
}

/// A workflow agent's own transcript, named by its run and agent ids rather than
/// found among the parent's sub-agent files; read and cached the same way.
pub(crate) fn read(path: String) -> Result<Messages, AdapterError> {
    read_child(path, None)
}

fn unavailable() -> AdapterError {
    AdapterError::Unavailable("Sub-agent transcript is unavailable")
}

fn agent_id(file: &str) -> Option<&str> {
    Path::new(file)
        .file_stem()?
        .to_str()?
        .strip_prefix("agent-")
}

fn read_child(path: String, parent: Option<&DiscoveredFiles>) -> Result<Messages, AdapterError> {
    let mut hash = DefaultHasher::new();
    path.hash(&mut hash);
    let _parse = PARSE_LOCKS[hash.finish() as usize % PARSE_LOCKS.len()].lock_recover();
    let stamp = Stamp::read(Path::new(&path))?;
    let base = match cache::lookup(&path, &stamp) {
        Ok(messages) => return Ok(messages),
        Err(stale) => stale,
    };
    let entry = Arc::new(parse(path, stamp, base, parent)?);
    let messages = Arc::clone(&entry.messages);
    if !entry.parse.unresolved_fork
        && Stamp::read(Path::new(&entry.path)).is_ok_and(|after| after == entry.stamp)
    {
        cache::keep(entry);
    }
    Ok(messages)
}

/// Reads the child and attaches its own nested calls' facts, so a cached
/// entry is served as-is on every later page. A live agent's transcript is
/// read once, then only what each append adds: a cached parse is carried on
/// only when the same file grew and still holds the last 64 KiB it consumed.
/// The CLI appends, and otherwise only drops a record it just wrote (a
/// truncate within its last 64 KiB, or the file written anew without it);
/// either changes those bytes, so the file is read again from the start.
fn parse(
    path: String,
    stamp: Stamp,
    base: Option<Arc<ChildEntry>>,
    parent: Option<&DiscoveredFiles>,
) -> Result<ChildEntry, AdapterError> {
    let base = base.filter(|base| {
        base.stamp.grew_into(&stamp)
            && base.parse.end <= stamp.0
            && reader::continues(&path, base.parse.end, &base.parse.last)
    });
    let (mut state, mut rows) = match base.map(Arc::try_unwrap) {
        Some(Ok(base)) => (base.parse, Arc::unwrap_or_clone(base.messages)),
        Some(Err(shared)) => (shared.parse.clone(), shared.messages.as_ref().clone()),
        None => (ParseState::default(), Vec::new()),
    };
    let launch = || fork_launch(parent?, agent_id(&path)?);
    let lines = reader::visit_lines_from(&path, state.end, |line| {
        state.observe(line, &mut rows, launch)
    })?;
    state.end = lines.end;
    reader::carry_fingerprint(&mut state.last, lines.last);
    // A last record with no newline yet counts once it is a whole record.
    if let Ok(tail) = std::str::from_utf8(&lines.tail)
        && serde_json::from_str::<Value>(tail).is_ok_and(|value| value.is_object())
    {
        state.observe(tail, &mut rows, launch);
        state.end += lines.tail.len() as u64;
        reader::keep_fingerprint(&mut state.last, &lines.tail);
    }
    // Facts only grow, and applying them sets each row's whole map: applying
    // again after an append updates rows an earlier read already applied to.
    state.facts.apply_child(&mut rows, &state.agents);
    Ok(ChildEntry {
        path,
        stamp,
        messages: Arc::new(rows),
        parse: state,
    })
}

/// Where a parse of a child stopped and what it had seen, so the next read of
/// the same file continues from there.
#[derive(Clone, Default)]
pub(super) struct ParseState {
    /// Just past the last record consumed.
    end: u64,
    /// At least the last 64 KiB before `end` (or all of it), to tell an append
    /// from a rewrite.
    last: Vec<u8>,
    fork_launch: Option<String>,
    unresolved_fork: bool,
    seen: HashSet<String>,
    seen_api: HashSet<String>,
    facts: history_agent_facts::AgentFacts,
    agents: HashMap<String, String>,
}

impl ParseState {
    fn observe(
        &mut self,
        line: &str,
        rows: &mut Vec<ChatMessage>,
        launch: impl FnOnce() -> Option<String>,
    ) {
        let Ok(mut entry) = serde_json::from_str::<Value>(line) else {
            return;
        };
        // Ordinary children can open by native id without scanning their parent.
        if entry["type"] == "fork-context-ref" {
            self.fork_launch = launch();
            self.unresolved_fork = self.fork_launch.is_none();
            return;
        }
        remove_inherited_dispatch(&mut entry, self.fork_launch.as_deref());
        self.facts.observe(&entry);
        capture_agent_id_mapping(&entry, &mut self.agents);
        if !is_strict_true(entry.get("isMeta"))
            && !is_strict_true(entry.get("isCompactSummary"))
            && matches!(entry["type"].as_str(), Some("assistant" | "user"))
            && let Some(mut message) = convert_history_entry(&entry, "", &mut self.seen_api)
        {
            if let Some(uuid) = entry["uuid"].as_str().filter(|id| !id.is_empty()) {
                message.id = uuid.into();
                if message.r#type == ChatMessageType::Assistant {
                    message.metadata.get_or_insert_default().insert(
                        mainframe_types::transcript_presentation::TURN_GROUP_KEY.into(),
                        Value::String(uuid.into()),
                    );
                }
            }
            if self.seen.insert(message.id.clone()) {
                rows.push(message);
            }
        }
    }
}

#[cfg(test)]
#[path = "history_child_reread_tests.rs"]
mod reread_tests;
#[cfg(test)]
#[path = "history_child_tests.rs"]
mod tests;
