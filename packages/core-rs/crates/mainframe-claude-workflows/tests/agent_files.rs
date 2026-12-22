//! The join from a run snapshot to each agent's saved files, over synthetic
//! files laid out as the Claude CLI lays them out:
//! `<session>/workflows/<runId>.json` for the record and
//! `<session>/subagents/workflows/<runId>/{journal.jsonl,agent-<agentId>.jsonl}`.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::path::Path;

use mainframe_claude_workflows::agent_files::{
    AgentFilesError, agent_transcript_path, is_run_id, read_agent_files, run_files_dir,
};
use mainframe_claude_workflows::record::read_run_records;
use mainframe_types::claude_workflow::ClaudeWorkflowAgentFilesState as Files;
use serde_json::{Value, json};

const SESSION: &str = "session-1";
const RUN: &str = "wf_abc12345-x1y";

fn write(path: &Path, contents: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, contents).unwrap();
}

fn lines(values: &[Value]) -> String {
    values.iter().map(|value| format!("{value}\n")).collect()
}

fn agent(index: i64, agent_id: &str, label: &str) -> Value {
    json!({"type": "workflow_agent", "index": index, "phaseIndex": 0, "label": label,
        "agentId": agent_id, "state": "done", "promptPreview": "preview", "promptFramed": false})
}

fn record(project: &Path, run_id: &str, agents: Vec<Value>) {
    let mut progress = vec![json!({"type": "workflow_phase", "index": 0, "title": "Review"})];
    progress.extend(agents);
    let value = json!({"taskId": "task1", "runId": run_id, "workflowName": "review",
        "status": "completed", "durationMs": 10, "workflowProgress": progress});
    write(
        &project
            .join(SESSION)
            .join("workflows")
            .join(format!("{run_id}.json")),
        &value.to_string(),
    );
}

/// Written where the CLI writes it, independently of `run_files_dir`.
fn run_dir(project: &Path) -> std::path::PathBuf {
    project
        .join(SESSION)
        .join("subagents")
        .join("workflows")
        .join(RUN)
}

fn transcript(prompt: &str) -> String {
    lines(&[
        json!({"type": "user", "isSidechain": true, "parentUuid": null, "agentId": "x",
            "message": {"role": "user", "content": prompt}}),
        json!({"type": "assistant", "message": {"role": "assistant",
            "content": [{"type": "text", "text": "answer"}]}}),
    ])
}

#[tokio::test]
async fn record_agents_join_their_own_transcripts_and_journal_entries() {
    let root = tempfile::tempdir().unwrap();
    let project = root.path();
    // The same label twice: the agent id, never the label, names the file.
    record(
        project,
        RUN,
        vec![
            agent(0, "aaa111", "reviewer"),
            agent(1, "bbb222", "reviewer"),
        ],
    );
    let dir = run_dir(project);
    write(
        &dir.join("journal.jsonl"),
        &lines(&[
            json!({"type": "launched"}),
            json!({"type": "started", "agentId": "aaa111", "key": "k0", "label": "reviewer", "phase": "Review"}),
            json!({"type": "started", "agentId": "bbb222", "key": "k1", "label": "reviewer", "phase": "Review"}),
            json!({"type": "result", "agentId": "aaa111", "key": "k0", "result": "First answer", "toolsUsed": []}),
            json!({"type": "result", "agentId": "bbb222", "key": "k1", "result": {"verdict": "ship"}, "toolsUsed": []}),
        ]),
    );
    write(
        &dir.join("agent-aaa111.jsonl"),
        &transcript("Review part one"),
    );
    write(
        &dir.join("agent-bbb222.jsonl"),
        &transcript("Review part two"),
    );
    write(&dir.join("agent-aaa111.meta.json"), "{}");

    let runs = read_run_records(project, SESSION).await;
    assert_eq!(runs.len(), 1);
    let run = &runs[0];
    let run_id = run.run_id.as_deref().unwrap();
    assert_eq!(run.agents[0].prompt_preview.as_deref(), Some("preview"));

    let first = read_agent_files(project, SESSION, run_id, &run.agents[0].agent_id)
        .await
        .unwrap();
    let second = read_agent_files(project, SESSION, run_id, &run.agents[1].agent_id)
        .await
        .unwrap();
    assert_eq!(first.files, Files::Saved);
    assert_eq!(first.prompt.as_deref(), Some("Review part one"));
    assert_eq!(first.result, Some(json!("First answer")));
    assert!(first.started);
    assert_eq!(second.prompt.as_deref(), Some("Review part two"));
    assert_eq!(second.result, Some(json!({"verdict": "ship"})));
}

#[tokio::test]
async fn a_run_still_writing_has_a_start_and_no_result() {
    let root = tempfile::tempdir().unwrap();
    let dir = run_dir(root.path());
    // The CLI is mid-append: the last journal line is torn.
    write(
        &dir.join("journal.jsonl"),
        "{\"type\":\"launched\"}\n{\"type\":\"started\",\"agentId\":\"aaa111\"}\n{\"type\":\"result\",\"agentId\":\"aaa1",
    );
    write(
        &dir.join("agent-aaa111.jsonl"),
        &transcript("Still working"),
    );
    let files = read_agent_files(root.path(), SESSION, RUN, "aaa111")
        .await
        .unwrap();
    assert_eq!(files.files, Files::Saved);
    assert!(files.started);
    assert_eq!(files.result, None);
    assert_eq!(files.prompt.as_deref(), Some("Still working"));
}

#[tokio::test]
async fn a_queued_agent_has_neither_a_start_nor_a_transcript() {
    let root = tempfile::tempdir().unwrap();
    write(
        &run_dir(root.path()).join("journal.jsonl"),
        "{\"type\":\"launched\"}\n",
    );
    let files = read_agent_files(root.path(), SESSION, RUN, "aaa111")
        .await
        .unwrap();
    assert_eq!(files.files, Files::AgentFileMissing);
    assert!(!files.started);
}

#[tokio::test]
async fn a_missing_agent_file_keeps_the_journal_result() {
    let root = tempfile::tempdir().unwrap();
    let dir = run_dir(root.path());
    write(
        &dir.join("journal.jsonl"),
        &lines(&[
            json!({"type": "started", "agentId": "aaa111"}),
            json!({"type": "result", "agentId": "aaa111", "result": "Saved answer"}),
        ]),
    );
    // Another agent's transcript does not stand in for this one.
    write(&dir.join("agent-bbb222.jsonl"), &transcript("Other agent"));
    let files = read_agent_files(root.path(), SESSION, RUN, "aaa111")
        .await
        .unwrap();
    assert_eq!(files.files, Files::AgentFileMissing);
    assert_eq!(files.prompt, None);
    assert_eq!(files.result, Some(json!("Saved answer")));
}

#[tokio::test]
async fn a_run_from_before_these_files_has_no_directory() {
    let root = tempfile::tempdir().unwrap();
    record(root.path(), RUN, vec![agent(0, "aaa111", "reviewer")]);
    let files = read_agent_files(root.path(), SESSION, RUN, "aaa111")
        .await
        .unwrap();
    assert_eq!(files.files, Files::RunFilesMissing);
    assert!(!files.started);
    assert_eq!(files.result, None);
}

#[tokio::test]
async fn a_crash_mid_run_leaves_a_transcript_without_a_result() {
    let root = tempfile::tempdir().unwrap();
    let dir = run_dir(root.path());
    write(
        &dir.join("journal.jsonl"),
        &lines(&[json!({"type": "started", "agentId": "aaa111"})]),
    );
    // The transcript ends mid-record too.
    let mut partial = transcript("Crashed");
    partial.push_str("{\"type\":\"assistant\",\"message\":{\"con");
    write(&dir.join("agent-aaa111.jsonl"), &partial);
    let files = read_agent_files(root.path(), SESSION, RUN, "aaa111")
        .await
        .unwrap();
    assert_eq!(files.files, Files::Saved);
    assert!(files.started);
    assert_eq!(files.result, None);
    assert_eq!(files.prompt.as_deref(), Some("Crashed"));
}

#[tokio::test]
async fn a_prompt_in_text_blocks_is_read_and_anything_else_is_not() {
    let root = tempfile::tempdir().unwrap();
    let dir = run_dir(root.path());
    let blocks = json!({"type": "user", "message": {"content": [
        {"type": "text", "text": "Line one"}, {"type": "image"}, {"type": "text", "text": "Line two"}]}});
    write(&dir.join("agent-aaa111.jsonl"), &lines(&[blocks]));
    write(
        &dir.join("agent-bbb222.jsonl"),
        &lines(&[json!({"type": "assistant", "message": {"content": "not a prompt"}})]),
    );
    let blocks = read_agent_files(root.path(), SESSION, RUN, "aaa111")
        .await
        .unwrap();
    assert_eq!(blocks.prompt.as_deref(), Some("Line one\nLine two"));
    let other = read_agent_files(root.path(), SESSION, RUN, "bbb222")
        .await
        .unwrap();
    assert_eq!(other.files, Files::Saved);
    assert_eq!(other.prompt, None);

    // A prompt line cut inside a multi-byte character is no prompt, not an error.
    std::fs::write(
        dir.join("agent-ccc333.jsonl"),
        b"{\"type\":\"user\",\"x\":\"\xe2\x82\n",
    )
    .unwrap();
    let cut = read_agent_files(root.path(), SESSION, RUN, "ccc333")
        .await
        .unwrap();
    assert_eq!((cut.files, cut.prompt), (Files::Saved, None));
}

#[tokio::test]
async fn ids_that_could_leave_the_session_directory_are_refused() {
    let root = tempfile::tempdir().unwrap();
    for run_id in ["", "wf_", "../wf_x", "wf_../x", "wf_a/b", "run_1", "wf_a.b"] {
        assert!(!is_run_id(run_id), "{run_id}");
        assert!(matches!(
            read_agent_files(root.path(), SESSION, run_id, "aaa111").await,
            Err(AgentFilesError::InvalidRunId)
        ));
    }
    let dir = run_files_dir(root.path(), SESSION, RUN).unwrap();
    assert_eq!(dir, run_dir(root.path()));
    for agent_id in ["", "..", "a/b", "a.jsonl"] {
        assert_eq!(agent_transcript_path(&dir, agent_id), None, "{agent_id}");
        assert!(matches!(
            read_agent_files(root.path(), SESSION, RUN, agent_id).await,
            Err(AgentFilesError::InvalidAgentId)
        ));
    }
    assert_eq!(
        agent_transcript_path(&dir, "aaa111").unwrap(),
        root.path()
            .join("session-1/subagents/workflows/wf_abc12345-x1y/agent-aaa111.jsonl")
    );
}

#[cfg(unix)]
#[tokio::test]
async fn agent_file_metadata_errors_reach_the_caller() {
    let root = tempfile::tempdir().unwrap();
    let run = run_dir(root.path());
    std::fs::create_dir_all(&run).unwrap();
    let transcript = agent_transcript_path(&run, "aaa111").unwrap();
    std::os::unix::fs::symlink(&transcript, &transcript).unwrap();
    assert!(matches!(
        read_agent_files(root.path(), SESSION, RUN, "aaa111").await,
        Err(AgentFilesError::Io(_))
    ));
}
