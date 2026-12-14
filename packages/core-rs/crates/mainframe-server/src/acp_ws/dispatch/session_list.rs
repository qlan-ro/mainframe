//! `session/list`: the chats of this connection's adapter that a client can
//! resume on its own, newest activity first, in pages behind an opaque
//! cursor. Archived, temporary (side chats included) and automation-run chats
//! are left out, as the default sessions list leaves them out.

use std::collections::HashMap;
use std::sync::Arc;

use mainframe_acp::rpc;
use mainframe_acp::session_setup::same_path;
use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, SessionSetupMeta};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest};
use mainframe_types::acp::session::{ListSessionsRequest, ListSessionsResponse, SessionInfo};
use mainframe_types::chat::Chat;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::ctx::AppCtx;

use super::super::facade_conn::FacadeConnection;

const PAGE_SIZE: usize = 50;
const CURSOR_PREFIX: &str = "v1.";

/// Where a page ends: the last session's sort key.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
struct Keyset {
    updated_at: String,
    id: String,
}

/// Runs off the socket loop: listing reads every chat row.
pub(super) fn start_list(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) {
    let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
    tokio::spawn(async move {
        let response = match list(request.params, &ctx, &connection.profile).await {
            Ok(result) => rpc::success_response(request.id, result),
            Err(error) => rpc::error_response(request.id, error),
        };
        connection.send_json(&response);
    });
}

async fn list(
    params: Option<Value>,
    ctx: &AppCtx,
    profile: &str,
) -> Result<Value, JsonRpcErrorObject> {
    let request: ListSessionsRequest = match params {
        Some(params) => {
            serde_json::from_value(params).map_err(|err| rpc::invalid_params(&err.to_string()))?
        }
        None => ListSessionsRequest::default(),
    };
    if request
        .cwd
        .as_deref()
        .is_some_and(|cwd| !std::path::Path::new(cwd).is_absolute())
    {
        return Err(rpc::invalid_params("cwd must be an absolute path"));
    }
    let after = request.cursor.as_deref().map(decode_cursor).transpose()?;
    let mut sessions = listed_sessions(ctx, profile, request.cwd.as_deref()).await?;
    sessions.sort_by(|left, right| right.0.cmp(&left.0));
    let mut page: Vec<(Keyset, SessionInfo)> = sessions
        .into_iter()
        .filter(|(key, _)| after.as_ref().is_none_or(|after| key < after))
        .take(PAGE_SIZE + 1)
        .collect();
    let next_cursor = (page.len() > PAGE_SIZE).then(|| {
        page.truncate(PAGE_SIZE);
        page.last().map(|(key, _)| encode_cursor(key))
    });
    let response = ListSessionsResponse {
        sessions: page.into_iter().map(|(_, info)| info).collect(),
        next_cursor: next_cursor.flatten(),
        meta: None,
    };
    serde_json::to_value(response).map_err(|_| rpc::internal_error("session/list reply"))
}

async fn listed_sessions(
    ctx: &AppCtx,
    profile: &str,
    cwd: Option<&str>,
) -> Result<Vec<(Keyset, SessionInfo)>, JsonRpcErrorObject> {
    let failed = |error: &dyn std::fmt::Display| {
        tracing::warn!(%error, "session/list could not read chats");
        rpc::internal_error("sessions could not be listed")
    };
    let chats = ctx
        .chat
        .chat_manager
        .list_filtered(None, None, false, false, false)
        .map_err(|error| failed(&error))?;
    let projects: HashMap<String, String> = ctx
        .core
        .db
        .call(|db| db.projects.list())
        .await
        .map_err(|error| failed(&error))?
        .into_iter()
        .map(|project| (project.id, project.path))
        .collect();
    Ok(chats
        .into_iter()
        .filter(|chat| chat.adapter_id == profile && chat.automation_run_id.is_none())
        .filter_map(|chat| session_info(chat, &projects))
        .filter(|(_, info)| cwd.is_none_or(|cwd| same_path(&info.cwd, cwd)))
        .collect())
}

fn session_info(chat: Chat, projects: &HashMap<String, String>) -> Option<(Keyset, SessionInfo)> {
    let cwd = mainframe_chat::chat_cwd::chat_cwd(
        chat.worktree_path.as_deref(),
        chat.scratch_path.as_deref(),
        projects.get(&chat.project_id).cloned(),
    )?;
    let key = Keyset {
        updated_at: chat.updated_at.clone(),
        id: chat.id.clone(),
    };
    let setup = SessionSetupMeta {
        project_id: chat.project_id,
        cwd: None,
    };
    let info = SessionInfo {
        session_id: chat.id,
        cwd,
        title: chat.title,
        updated_at: Some(chat.updated_at),
        meta: Some(json!({ MAINFRAME_META_NAMESPACE: setup })),
    };
    Some((key, info))
}

fn encode_cursor(key: &Keyset) -> String {
    let json = serde_json::to_vec(key).unwrap_or_default();
    let hex: String = json.iter().map(|byte| format!("{byte:02x}")).collect();
    format!("{CURSOR_PREFIX}{hex}")
}

fn decode_cursor(cursor: &str) -> Result<Keyset, JsonRpcErrorObject> {
    let invalid = || rpc::invalid_params("unknown cursor");
    let hex = cursor.strip_prefix(CURSOR_PREFIX).ok_or_else(invalid)?;
    if hex.len() % 2 != 0 || !hex.is_ascii() {
        return Err(invalid());
    }
    let bytes = (0..hex.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&hex[at..at + 2], 16))
        .collect::<Result<Vec<u8>, _>>()
        .map_err(|_| invalid())?;
    serde_json::from_slice(&bytes).map_err(|_| invalid())
}
