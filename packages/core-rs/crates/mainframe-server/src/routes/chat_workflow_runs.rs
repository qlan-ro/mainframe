//! The disk backfill composer for the chat-history `workflowRuns` fold, and
//! the on-demand reads of one workflow agent's saved files for its Agent tab.
//!
//! Every Claude session the chat's segments ran on is scanned, so runs from
//! before a provider switch or a cleared context stay readable.

use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::get;
use mainframe_adapter_api::AdapterError;
use mainframe_adapter_claude::transcript::get_session_jsonl_path;
use mainframe_claude_workflows::agent_files::{
    AgentFilesError, agent_transcript_path, read_agent_files, run_files_dir,
};
use mainframe_claude_workflows::merge::merge_runs;
use mainframe_claude_workflows::record::read_run_records;
use mainframe_db::DbError;
use mainframe_types::claude_workflow::ClaudeWorkflowRun;
use mainframe_types::display::DisplayMessage;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok};

/// Where one Claude session of the chat keeps its files.
struct SessionFiles {
    session_id: String,
    project_dir: PathBuf,
}

/// The chat's Claude sessions, the current one first. Uses the stored cwd
/// because transcript records outlive deleted worktrees.
async fn claude_sessions(ctx: &AppCtx, chat_id: &str) -> Result<Vec<SessionFiles>, DbError> {
    let chat_id = chat_id.to_string();
    let found = ctx.core.db.call(move |db| {
        let Some(chat) = db.chats.get(&chat_id)? else {
            return Ok(None);
        };
        let Some(project) = db.projects.get(&chat.project_id)? else {
            return Ok(None);
        };
        let cwd = chat.worktree_path.or(chat.bound_project_path);
        let layout = db.segments.layout(&chat_id)?;
        Ok(Some((layout, cwd.unwrap_or(project.path))))
    });
    let Some((layout, cwd)) = found.await? else {
        return Ok(Vec::new());
    };
    let natives = layout.natives_newest_first().into_iter();
    let sessions = natives
        .filter(|native| native.adapter_id == "claude")
        .filter_map(|native| native.native_session_id.clone());
    Ok(sessions
        .map(|session_id| SessionFiles {
            project_dir: get_session_jsonl_path(&session_id, &cwd).project_dir.into(),
            session_id,
        })
        .collect())
}

/// The session whose files hold `run_id`, or the current one when none does.
async fn session_of_run(
    ctx: &AppCtx,
    chat_id: &str,
    run_id: &str,
) -> Result<Option<SessionFiles>, DbError> {
    let sessions = claude_sessions(ctx, chat_id).await?;
    let mut holder = 0;
    for (index, session) in sessions.iter().enumerate() {
        let run_dir = run_files_dir(&session.project_dir, &session.session_id, run_id);
        if let Some(run_dir) = run_dir
            && tokio::fs::try_exists(&run_dir).await.unwrap_or(false)
        {
            holder = index;
            break;
        }
    }
    Ok(sessions.into_iter().nth(holder))
}

/// Folds `ctx.core.claude_workflows`'s retained runs with on-disk `wf_<runId>.json`
/// records for `chat_id`'s Claude sessions, per the store contract's
/// `merge_runs` precedence. Returns the in-memory runs unchanged when the chat
/// has no Claude session or resolvable cwd.
pub(crate) async fn workflow_runs_for_chat(ctx: &AppCtx, chat_id: &str) -> Vec<ClaudeWorkflowRun> {
    let memory = ctx.core.claude_workflows.runs_for_chat(chat_id);
    let sessions = match claude_sessions(ctx, chat_id).await {
        Ok(sessions) => sessions,
        Err(err) => {
            tracing::warn!(chat_id, error = %err, "Workflow history is incomplete");
            return memory;
        }
    };
    let mut records = Vec::new();
    for session in sessions {
        records.extend(read_run_records(&session.project_dir, &session.session_id).await);
    }
    merge_runs(memory, records)
}

/// One workflow agent's own transcript, ready for the client, for the
/// sub-agent history requests that name a `workflowRunId`.
pub(crate) async fn workflow_agent_messages(
    ctx: &AppCtx,
    chat_id: &str,
    run_id: &str,
    agent_id: &str,
) -> Result<Vec<DisplayMessage>, AdapterError> {
    const UNAVAILABLE: AdapterError =
        AdapterError::Unavailable("Workflow agent transcript is unavailable");
    let session = session_of_run(ctx, chat_id, run_id)
        .await
        .map_err(|err| {
            tracing::error!(chat_id, error = %err, "Workflow session lookup failed");
            AdapterError::Invariant("Workflow session lookup failed")
        })?
        .ok_or(UNAVAILABLE)?;
    let run_dir =
        run_files_dir(&session.project_dir, &session.session_id, run_id).ok_or(UNAVAILABLE)?;
    let path = agent_transcript_path(&run_dir, agent_id).ok_or(UNAVAILABLE)?;
    let raw = mainframe_adapter_claude::history::load_workflow_agent(path).await?;
    Ok(ctx.chat.chat_manager.prepare_child_history(chat_id, &raw))
}

/// What the agent's Agent tab reads besides its steps: which of its files
/// exist, its prompt and the journal's start and result.
async fn agent_files(
    State(ctx): State<Arc<AppCtx>>,
    UrlPath((id, run_id, agent_id)): UrlPath<(String, String, String)>,
) -> Response {
    let session = match session_of_run(&ctx, &id, &run_id).await {
        Ok(Some(session)) => session,
        Ok(None) => {
            return fail(
                StatusCode::NOT_FOUND,
                "This session has not started in Claude Code yet",
            );
        }
        Err(err) => {
            tracing::error!(chat_id = id, error = %err, "Workflow session lookup failed");
            return fail(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error");
        }
    };
    let files = read_agent_files(
        &session.project_dir,
        &session.session_id,
        &run_id,
        &agent_id,
    );
    match files.await {
        Ok(files) => ok(files),
        Err(AgentFilesError::InvalidRunId | AgentFilesError::InvalidAgentId) => {
            fail(StatusCode::BAD_REQUEST, "Invalid workflow run or agent id")
        }
        Err(AgentFilesError::Io(err)) => {
            tracing::error!(chat_id = id, error = %err, "Failed to read workflow agent files");
            fail(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
        }
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route(
        "/api/chats/{id}/workflow-runs/{run_id}/agents/{agent_id}",
        get(agent_files),
    )
}
