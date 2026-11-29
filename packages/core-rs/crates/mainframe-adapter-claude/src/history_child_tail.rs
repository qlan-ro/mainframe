use std::io::{BufRead, Read, Seek, SeekFrom};

use super::*;

#[derive(Clone, Default)]
pub(super) struct Tail {
    offset: u64,
    seen: HashSet<String>,
    seen_api: HashSet<String>,
    facts: history_agent_facts::AgentFacts,
    agents: HashMap<String, String>,
}

impl Tail {
    fn observe(&mut self, line: &[u8], rows: &mut Vec<ChatMessage>) {
        let Ok(entry) = serde_json::from_slice::<Value>(line) else {
            return;
        };
        self.facts.observe(&entry);
        capture_agent_id_mapping(&entry, &mut self.agents);
        if !is_strict_true(entry.get("isMeta"))
            && !is_strict_true(entry.get("isCompactSummary"))
            && matches!(entry["type"].as_str(), Some("assistant" | "user"))
            && let Some(message) = convert_history_entry(&entry, "", &mut self.seen_api)
            && self.seen.insert(message.id.clone())
        {
            rows.push(message);
        }
    }
}

pub(super) fn parse(
    path: String,
    stamp: Stamp,
    previous: Option<&ChildEntry>,
) -> Result<ChildEntry, AdapterError> {
    let (mut tail, mut rows) = previous
        .filter(|entry| stamp.grew_from(&entry.stamp))
        .map(|entry| (entry.tail.clone(), entry.messages.as_ref().clone()))
        .unwrap_or_default();
    let mut reader = reader::open_reader(&path)?;
    reader.seek(SeekFrom::Start(tail.offset))?;
    let mut reader = reader.take(stamp.0 - tail.offset);
    let mut line = Vec::new();
    loop {
        line.clear();
        let bytes = reader.read_until(b'\n', &mut line)?;
        if bytes == 0 {
            break;
        }
        tail.observe(&line, &mut rows);
        if line.ends_with(b"\n") {
            tail.offset += bytes as u64;
        }
    }
    tail.facts.apply_child(&mut rows, &tail.agents);
    Ok(ChildEntry {
        path,
        stamp,
        messages: Arc::new(rows),
        tail,
    })
}
