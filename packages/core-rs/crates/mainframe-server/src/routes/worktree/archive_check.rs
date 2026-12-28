use super::*;
use crate::respond::ApiError;
use mainframe_services::workspace::{RemovalLoss, work_lost_by_removal};

pub(super) async fn check(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let manager = &ctx.chat.chat_manager;
    let chat = manager
        .try_get_chat(&id)?
        .ok_or_else(ApiError::chat_not_found)?;
    let Some(path) = chat.worktree_path else {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "This session has no worktree",
        ));
    };
    let project = match chat.bound_project_path {
        Some(path) => path,
        None => ctx.require_project(&chat.project_id).await?.path,
    };
    let branch = chat.branch_name.as_deref();
    let found = delete_target::registered_worktree(&project, &path, branch).await?;
    let users = manager
        .worktree_users(&found.real_path)
        .await
        .map_err(|e| ApiError::internal("checking worktree sessions", e))?;
    let losses = work_lost_by_removal(&project, &found.real_path, branch).await;
    let reason = if users.iter().any(|user| user.chat_id != id) {
        Some("another open session uses it".to_string())
    } else {
        losses
            .iter()
            .find(|loss| !matches!(loss, RemovalLoss::BranchCommits(_)))
            .map(|loss| delete_text::describe(loss, branch.unwrap_or_default()))
    };
    Ok(ok(serde_json::json!({"path": path,"reason":reason,
        "keepBranch":losses.iter().any(|loss| matches!(loss,RemovalLoss::BranchCommits(_)))})))
}
