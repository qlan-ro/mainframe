//! The join from a run snapshot to what the Claude CLI saved for each of its
//! agents. The run record is `<session>/workflows/<runId>.json` (`record`);
//! the agents' files sit apart from it, under
//! `<session>/subagents/workflows/<runId>/`:
//!
//! - `journal.jsonl`: `launched`, then per agent `started` and `result`
//!   entries keyed by `agentId`;
//! - `agent-<agentId>.jsonl`: the agent's own transcript, prompt first;
//! - `agent-<agentId>.meta.json`.
//!
//! A snapshot's `runId` names the directory and each agent's `agentId` names
//! its transcript, so one agent costs one directory check, what the journal
//! gained since the last read (`journal`) and the first line of its
//! transcript. Nothing else is listed or read.

use std::io;
use std::path::{Path, PathBuf};

use mainframe_types::claude_workflow::{ClaudeWorkflowAgentFiles, ClaudeWorkflowAgentFilesState};

pub use crate::journal::{AgentJournal, read_agent_journal};
use serde_json::Value;
use tokio::io::AsyncBufReadExt as _;

/// The longest id accepted; the CLI's are far shorter (`wf_` + 12, 17 hex).
const MAX_ID_LEN: usize = 128;
/// The prompt line is read up to this many bytes; a longer one is no prompt.
const MAX_PROMPT_LINE: u64 = 4 * 1024 * 1024;

fn is_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_ID_LEN
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

/// `wf_<id>`, as the CLI names a run: anything else could leave the directory.
pub fn is_run_id(run_id: &str) -> bool {
    run_id.strip_prefix("wf_").is_some_and(is_id)
}

pub fn is_agent_id(agent_id: &str) -> bool {
    is_id(agent_id)
}

/// `<project_dir>/<session_id>/subagents/workflows/<run_id>`, for a valid run id.
pub fn run_files_dir(project_dir: &Path, session_id: &str, run_id: &str) -> Option<PathBuf> {
    is_run_id(run_id).then(|| {
        project_dir
            .join(session_id)
            .join("subagents")
            .join("workflows")
            .join(run_id)
    })
}

/// The agent's transcript inside its run's directory, for a valid agent id.
pub fn agent_transcript_path(run_dir: &Path, agent_id: &str) -> Option<PathBuf> {
    is_agent_id(agent_id).then(|| run_dir.join(format!("agent-{agent_id}.jsonl")))
}

/// The transcript's first record, when it is the prompt: a user message whose
/// content is text.
async fn read_prompt(path: &Path) -> io::Result<Option<String>> {
    let file = match tokio::fs::File::open(path).await {
        Ok(file) => file,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(err),
    };
    let mut reader =
        tokio::io::BufReader::new(tokio::io::AsyncReadExt::take(file, MAX_PROMPT_LINE));
    let mut line = String::new();
    reader.read_line(&mut line).await?;
    Ok(parse_prompt(&line))
}

fn parse_prompt(line: &str) -> Option<String> {
    let first: Value = serde_json::from_str(line.trim_end()).ok()?;
    if first.get("type").and_then(Value::as_str) != Some("user") {
        return None;
    }
    let content = first.get("message")?.get("content")?;
    let text = match content {
        Value::String(text) => text.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .filter(|block| block.get("type").and_then(Value::as_str) == Some("text"))
            .filter_map(|block| block.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => return None,
    };
    (!text.trim().is_empty()).then_some(text)
}

/// Why an agent's files cannot be looked up at all.
#[derive(Debug)]
pub enum AgentFilesError {
    InvalidRunId,
    InvalidAgentId,
    Io(io::Error),
}

/// Everything the Agent tab reads about one agent besides its steps.
pub async fn read_agent_files(
    project_dir: &Path,
    session_id: &str,
    run_id: &str,
    agent_id: &str,
) -> Result<ClaudeWorkflowAgentFiles, AgentFilesError> {
    let run_dir =
        run_files_dir(project_dir, session_id, run_id).ok_or(AgentFilesError::InvalidRunId)?;
    let transcript =
        agent_transcript_path(&run_dir, agent_id).ok_or(AgentFilesError::InvalidAgentId)?;
    if !metadata(&run_dir)
        .await
        .map_err(AgentFilesError::Io)?
        .is_some_and(|meta| meta.is_dir())
    {
        return Ok(ClaudeWorkflowAgentFiles {
            files: ClaudeWorkflowAgentFilesState::RunFilesMissing,
            prompt: None,
            started: false,
            result: None,
        });
    }
    let journal = crate::journal::try_read_agent_journal(&run_dir, agent_id)
        .await
        .map_err(AgentFilesError::Io)?;
    let saved = metadata(&transcript)
        .await
        .map_err(AgentFilesError::Io)?
        .is_some_and(|meta| meta.is_file());
    Ok(ClaudeWorkflowAgentFiles {
        files: if saved {
            ClaudeWorkflowAgentFilesState::Saved
        } else {
            ClaudeWorkflowAgentFilesState::AgentFileMissing
        },
        prompt: if saved {
            read_prompt(&transcript)
                .await
                .map_err(AgentFilesError::Io)?
        } else {
            None
        },
        started: journal.started,
        result: journal.result,
    })
}

async fn metadata(path: &Path) -> io::Result<Option<std::fs::Metadata>> {
    match tokio::fs::metadata(path).await {
        Ok(meta) => Ok(Some(meta)),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err),
    }
}
