use super::*;

#[derive(Deserialize)]
pub(super) struct ArchiveQuery {
    #[serde(rename = "deleteWorktree")]
    delete_worktree: Option<String>,
    #[serde(rename = "expectedUpdatedAt")]
    expected_updated_at: Option<String>,
}

pub(super) async fn archive(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ArchiveQuery>,
) -> Result<Response, ApiError> {
    let delete_worktree = q.delete_worktree.as_deref() == Some("true");
    let cm = &ctx.chat.chat_manager;
    if let Some(chat) = cm.get_chat(&id)
        && let Some(resp) = refuse_if_temporary(&chat, "archive")
    {
        return Ok(resp);
    }
    let worktree = cm
        .archive_if_unchanged(&id, delete_worktree, q.expected_updated_at.as_deref())
        .await?;
    Ok(ok(serde_json::json!({ "worktree": worktree })))
}
