use super::*;
use crate::respond::ok_empty;
use mainframe_types::git::{ArchiveRequest, IdleArchiveRequest};

#[derive(Deserialize)]
pub(super) struct ArchiveQuery {
    #[serde(rename = "deleteWorktree")]
    delete_worktree: Option<String>,
}

pub(super) async fn archive(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ArchiveQuery>,
    body: Bytes,
) -> Result<Response, ApiError> {
    // Older clients send nothing, or `null`.
    let Some(agreed) = parse_body::<Option<ArchiveRequest>>(&body) else {
        return Err(ApiError::BadRequest("Invalid request body".into()));
    };
    let ArchiveRequest { changed_copies } = agreed.unwrap_or_default();
    let delete_worktree = q.delete_worktree.as_deref() == Some("true");
    let cm = &ctx.chat.chat_manager;
    if let Some(chat) = cm.get_chat(&id)
        && let Some(resp) = refuse_if_temporary(&chat, "archive")
    {
        return Ok(resp);
    }
    let worktree = match delete_worktree {
        true => cm.archive_chat_and_worktree(&id, &changed_copies).await?,
        false => cm.try_archive_chat(&id, false).await?,
    };
    Ok(ok(serde_json::json!({ "worktree": worktree })))
}

/// Never answers 404 for a chat: clients read that as a daemon too old for this route.
pub(super) async fn archive_idle(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Response, ApiError> {
    let Some(seen) = parse_body::<IdleArchiveRequest>(&body) else {
        return Err(ApiError::BadRequest("Invalid request body".into()));
    };
    let cm = &ctx.chat.chat_manager;
    cm.archive_idle_chat(&id, &seen).await?;
    Ok(ok_empty())
}
