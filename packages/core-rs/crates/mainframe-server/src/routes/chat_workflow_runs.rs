//! The disk backfill composer for the chat-history `workflowRuns` fold, and
//! the on-demand reads of one workflow agent's saved files for its Agent tab.
//!
//! Only the chat's *current* `vendor_session_id` is scanned. Runs
//! recorded under a pre-resume session id (before the chat's last `--resume`)
//! are invisible to this backfill and render `Unavailable` — widening the scan
//! would need the chat's session lineage, which no current call site returns.

use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::get;
use mainframe_adapter_api::AdapterError;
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

/// Uses the stored cwd because transcript records outlive deleted worktrees.
async fn resolve_session(ctx: &AppCtx, chat_id: &str) -> Result<Option<(String, String)>, DbError> {
    let chat_id_owned = chat_id.to_string();
    let Some(chat) = ctx
        .core
        .db
        .call(move |db| db.chats.get(&chat_id_owned))
        .await?
    else {
        return Ok(None);
    };
    let Some(session_id) = chat.vendor_session_id else {
        return Ok(None);
    };
    let Some(project) = ctx
        .core
        .db
        .call(move |db| db.projects.get(&chat.project_id))
        .await?
    else {
        return Ok(None);
    };
    let cwd = chat.worktree_path.unwrap_or(project.path);
    Ok(Some((session_id, cwd)))
}

/// Folds `ctx.core.claude_workflows`'s retained runs with on-disk `wf_<runId>.json`
/// records for `chat_id`'s current session, per the store contract's
/// `merge_runs` precedence. Returns the in-memory runs unchanged when the chat
/// has no Claude session or resolvable cwd.
pub(crate) async fn workflow_runs_for_chat(ctx: &AppCtx, chat_id: &str) -> Vec<ClaudeWorkflowRun> {
    let memory = ctx.core.claude_workflows.runs_for_chat(chat_id);
    let (session_id, project_dir) = match session_dir(ctx, chat_id).await {
        Ok(Some(session)) => session,
        Ok(None) => return memory,
        Err(err) => {
            tracing::warn!(chat_id, error = %err, "Workflow history is incomplete");
            return memory;
        }
    };
    let records = read_run_records(&project_dir, &session_id).await;
    merge_runs(memory, records)
}

/// The chat's Claude session id and the project directory holding its files.
async fn session_dir(ctx: &AppCtx, chat_id: &str) -> Result<Option<(String, PathBuf)>, DbError> {
    let Some((session_id, cwd)) = resolve_session(ctx, chat_id).await? else {
        return Ok(None);
    };
    let project_dir =
        mainframe_adapter_claude::transcript::get_session_jsonl_path(&session_id, &cwd).project_dir;
    Ok(Some((session_id, PathBuf::from(project_dir))))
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
    let (session_id, project_dir) = session_dir(ctx, chat_id)
        .await
        .map_err(|err| {
            tracing::error!(chat_id, error = %err, "Workflow session lookup failed");
            AdapterError::Invariant("Workflow session lookup failed")
        })?
        .ok_or(UNAVAILABLE)?;
    let run_dir = run_files_dir(&project_dir, &session_id, run_id).ok_or(UNAVAILABLE)?;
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
    let (session_id, project_dir) = match session_dir(&ctx, &id).await {
        Ok(Some(session)) => session,
        Ok(None) => return fail(StatusCode::NOT_FOUND, "Chat has no Claude session"),
        Err(err) => {
            tracing::error!(chat_id = id, error = %err, "Workflow session lookup failed");
            return fail(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error");
        }
    };
    match read_agent_files(&project_dir, &session_id, &run_id, &agent_id).await {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn agent_files_returns_500_when_session_lookup_fails() {
        let ctx = AppCtx::test_ctx();
        ctx.core
            .db
            .call(|db| {
                db.connection().execute_batch("DROP TABLE chats")?;
                Ok(())
            })
            .await
            .unwrap();
        let response = agent_files(
            State(ctx),
            UrlPath(("chat".into(), "wf_run".into(), "agent".into())),
        )
        .await;
        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    }
}
