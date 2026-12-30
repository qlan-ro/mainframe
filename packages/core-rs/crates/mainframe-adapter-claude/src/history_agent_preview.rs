//! A reopened sub-agent's last steps, as its card shows them (#467, D2).
//!
//! The live stream appends every record of a running sub-agent to the parent
//! message that launched it (`on_subagent_record`); the wire then sends the
//! card with only its last steps (`mainframe_acp::encoder`, the sub-agent
//! preview). A parent load never parses children, so without this a reopened
//! card would show none. This reads the end of each child transcript, just far
//! enough to cover the steps the preview shows plus a margin for the step
//! groups that can straddle its start, converts the records with the live
//! stream's own conversion (`subagent_assistant_blocks`,
//! `subagent_user_blocks`) and appends them to the launching message, so the
//! card encodes the same live and reopened.
//!
//! A child resumed with `SendMessage` is split into rounds the way live
//! routes them (#1054): each round's steps go to the call that ran it.
//!
//! Full steps are the child transcript's own business (`history_child.rs`).

use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use mainframe_types::transcript_presentation::record_child_sources;
use serde_json::Value;

use crate::assistant_event::subagent_assistant_blocks;
use crate::computer_results::ToolCalls;
use crate::skill_path::SkillLookup;
use crate::user_event::subagent_user_blocks;

/// Step blocks read from a child's end before stopping: the preview's steps
/// (`mainframe_acp::encoder::SUBAGENT_PREVIEW_STEPS`) with room for the
/// grouped explore calls that can sit at the window's start.
const STEP_BLOCKS: usize = 12;
const FIRST_WINDOW: u64 = 64 * 1024;
const MAX_WINDOW: u64 = 4 * 1024 * 1024;

/// Each resumed agent's `SendMessage` calls, `(sent at, call)` in order
/// (`AgentFacts::resume_rounds`).
pub(crate) type Rounds = HashMap<String, Vec<(String, String)>>;

impl super::AgentFacts {
    /// Record that `call` resumed `agent`, as the agent's next round: its
    /// launch is round 0, so its first resume is round 1 (#467).
    pub(super) fn resume(&mut self, call: &str, agent: &str) {
        let round = 1 + self.resumes.values().filter(|(of, _)| of == agent).count();
        let resume = (agent.to_owned(), round);
        self.resumes.entry(call.to_owned()).or_insert(resume);
    }

    /// Each resumed agent's `SendMessage` calls as `(sent at, call)`, in the
    /// order they were made: where its child transcript's rounds begin.
    pub(crate) fn resume_rounds(&self) -> Rounds {
        let mut rounds = Rounds::new();
        for (call, (agent, _)) in &self.resumes {
            if let Some(at) = self.sent_at.get(call) {
                rounds
                    .entry(agent.clone())
                    .or_default()
                    .push((at.clone(), call.clone()));
            }
        }
        rounds.values_mut().for_each(|calls| calls.sort());
        rounds
    }
}

/// One child record's blocks, with the record's `(uuid, is user)` that live
/// records as presentation sources (#1054), in every round (#467).
struct Record {
    source: Option<(String, bool)>,
    blocks: Vec<MessageContent>,
}

/// Append each launched child's last steps to the message holding its call.
/// A child resumed with `SendMessage` contributes each round's last steps to
/// the call that ran it: the launch, then each resume (#1054).
pub(crate) fn inject(
    messages: &mut [ChatMessage],
    agents: &HashMap<String, String>,
    files: &HashSet<String>,
    rounds: &Rounds,
    skills: &SkillLookup,
) {
    let by_agent: HashMap<&str, &str> = files
        .iter()
        .filter_map(|file| {
            let agent = Path::new(file)
                .file_stem()?
                .to_str()?
                .strip_prefix("agent-")?;
            Some((agent, file.as_str()))
        })
        .filter(|(agent, _)| agents.contains_key(*agent))
        .collect();
    let mut by_call: HashMap<&str, &str> = HashMap::new();
    for &agent in by_agent.keys() {
        by_call.insert(agents[agent].as_str(), agent);
        for (_, call) in rounds.get(agent).into_iter().flatten() {
            by_call.insert(call.as_str(), agent);
        }
    }
    if by_call.is_empty() {
        return;
    }
    let mut steps: HashMap<String, Vec<Record>> = HashMap::new();
    let mut read: HashSet<&str> = HashSet::new();
    for message in messages {
        for call in calls(message) {
            let Some(&agent) = by_call.get(call.as_str()) else {
                continue;
            };
            if read.insert(agent) {
                let launch = agents[agent].as_str();
                steps.extend(child_steps(
                    by_agent[agent],
                    launch,
                    rounds.get(agent),
                    skills,
                ));
            }
            for record in steps.remove(&call).into_iter().flatten() {
                let recorded = record.source.as_ref().is_none_or(|(uuid, user)| {
                    record_child_sources(message, &call, uuid, *user, record.blocks.len())
                });
                if recorded {
                    message.content.extend(record.blocks);
                }
            }
        }
    }
}

/// The top-level calls in `message` a child's steps can hang under.
fn calls(message: &ChatMessage) -> Vec<String> {
    message
        .content
        .iter()
        .filter_map(|block| match block {
            MessageContent::Node(MessageContentNode::ToolUse {
                id,
                name,
                parent_tool_use_id: None,
                ..
            }) if matches!(name.as_str(), "Agent" | "Task" | "SendMessage") => Some(id.clone()),
            _ => None,
        })
        .collect()
}

/// A child's steps by the call each hangs under: all under the launch, or
/// each round's under the call that ran it when the child was resumed.
fn child_steps(
    file: &str,
    launch: &str,
    resumes: Option<&Vec<(String, String)>>,
    skills: &SkillLookup,
) -> Vec<(String, Vec<Record>)> {
    match resumes {
        Some(resumes) => round_steps(file, launch, resumes, skills),
        None => vec![(launch.to_string(), last_steps(file, launch, skills))],
    }
}

fn is_step(block: &MessageContent) -> bool {
    !matches!(
        block,
        MessageContent::Node(MessageContentNode::ToolResult { .. })
    )
}

fn steps(records: &[Record]) -> usize {
    let blocks = records.iter().flat_map(|record| &record.blocks);
    blocks.filter(|block| is_step(block)).count()
}

/// The child's newest records, oldest first: from the start of the file
/// when it is short, else from a line boundary far enough back to hold
/// [`STEP_BLOCKS`] steps.
fn last_steps(path: &str, call: &str, skills: &SkillLookup) -> Vec<Record> {
    let Ok(mut file) = std::fs::File::open(path) else {
        return Vec::new();
    };
    let Ok(length) = file.metadata().map(|meta| meta.len()) else {
        return Vec::new();
    };
    let mut window = FIRST_WINDOW;
    loop {
        let start = length.saturating_sub(window);
        let mut bytes = Vec::new();
        if file.seek(SeekFrom::Start(start)).is_err()
            || (&mut file)
                .take(length - start)
                .read_to_end(&mut bytes)
                .is_err()
        {
            return Vec::new();
        }
        let records = convert(&bytes, start != 0, call, skills);
        if start == 0 || steps(&records) >= STEP_BLOCKS || window >= MAX_WINDOW {
            return records;
        }
        window *= 2;
    }
}

fn convert(bytes: &[u8], cut: bool, call: &str, skills: &SkillLookup) -> Vec<Record> {
    let mut lines = bytes.split(|byte| *byte == b'\n');
    if cut {
        lines.next();
    }
    let mut calls = ToolCalls::default();
    lines
        .filter_map(|line| serde_json::from_slice::<Value>(line).ok())
        .map(|record| calls.screen(&record).into_owned())
        .filter_map(|record| self::record(record, call, call, skills))
        .collect()
}

/// One child record tagged with `call`, with its identity and role.
fn record(mut record: Value, launch: &str, call: &str, skills: &SkillLookup) -> Option<Record> {
    crate::history::remove_inherited_dispatch(&mut record, Some(launch));
    let blocks = record_blocks(&record, call, skills);
    let uuid = record["uuid"].as_str().filter(|uuid| !uuid.is_empty());
    let source = uuid.map(|uuid| (uuid.to_string(), record["type"] == "user"));
    (!blocks.is_empty()).then_some(Record { source, blocks })
}

/// One child record as blocks tagged with `call`, by the live conversion.
fn record_blocks(record: &Value, call: &str, skills: &SkillLookup) -> Vec<MessageContent> {
    match record.get("type").and_then(Value::as_str) {
        Some("assistant") => record
            .pointer("/message/content")
            .and_then(Value::as_array)
            .map(|content| subagent_assistant_blocks(content, call))
            .unwrap_or_default(),
        Some("user") => subagent_user_blocks(record, skills, call).0,
        _ => Vec::new(),
    }
}

/// A resumed child's rounds, each as its newest steps tagged with the call
/// that ran it: the launch, then each resume. A round runs only once the one
/// before has stopped, so a record belongs to the last call made before it,
/// as live routes it (`session_state::child_call`). Reads the whole
/// transcript, which only a resumed child pays.
fn round_steps(
    path: &str,
    launch: &str,
    resumes: &[(String, String)],
    skills: &SkillLookup,
) -> Vec<(String, Vec<Record>)> {
    let Ok(bytes) = std::fs::read(path) else {
        return Vec::new();
    };
    let calls: Vec<&str> = std::iter::once(launch)
        .chain(resumes.iter().map(|(_, call)| call.as_str()))
        .collect();
    let mut rounds: Vec<Vec<Record>> = calls.iter().map(|_| Vec::new()).collect();
    let mut round = 0;
    let mut tool_calls = ToolCalls::default();
    for line in bytes.split(|byte| *byte == b'\n') {
        let Ok(record) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        let record = tool_calls.screen(&record).into_owned();
        if let Some(at) = record["timestamp"].as_str() {
            let started = resumes.iter().take_while(|(sent, _)| sent.as_str() <= at);
            round = round.max(started.count());
        }
        if let Some(record) = self::record(record, launch, calls[round], skills) {
            rounds[round].push(record);
        }
    }
    calls
        .into_iter()
        .zip(rounds)
        .map(|(call, records)| (call.to_string(), newest(records)))
        .collect()
}

/// The newest whole records holding [`STEP_BLOCKS`] steps, oldest first.
fn newest(mut records: Vec<Record>) -> Vec<Record> {
    let mut start = records.len();
    let mut steps = 0;
    while start > 0 && steps < STEP_BLOCKS {
        start -= 1;
        steps += self::steps(&records[start..=start]);
    }
    records.split_off(start)
}

#[cfg(test)]
#[path = "history_agent_preview_tests.rs"]
mod tests;
