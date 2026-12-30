//! A worktree delete refuses to lose work and says what it would lose. It goes
//! ahead only when the caller sends back the token that names those exact
//! losses, and only while they still match it.

use std::sync::Arc;

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use mainframe_chat::WorktreeUser;
use mainframe_services::workspace::{
    AgreedLoss, BranchAt, BranchRule, LinkedFiles, RemovalLoss, WorktreeRemoval, changed_copies,
    removal_identity, remove_worktree, remove_worktree_keeping_work, work_lost_by_removal,
};
use sha2::{Digest, Sha256};

use super::delete_target::RegisteredWorktree;
use super::delete_text::{
    CHANGED, GIT_REFUSED, UNCONFIRMABLE, UNLISTED, describe, ignored_files, kept_because,
    open_sessions,
};
use crate::ctx::AppCtx;
use crate::respond::ApiError;

/// What deleting the worktree now would lose, who runs in it, and the token naming both.
pub(super) struct Review {
    pub users: Vec<WorktreeUser>,
    lost: Option<String>,
    /// The ignored files `lost` names.
    ignored: Vec<String>,
    /// Nothing but `ignored` is lost, so git's own checks can still run.
    git_agrees: bool,
    /// `None` when git could not read the losses, or they hold work it cannot
    /// name, so nothing can acknowledge them.
    token: Option<String>,
    /// The branch commit the token names, which is the only one a forced delete removes.
    branch_tip: Option<String>,
    locked: bool,
}

pub(super) async fn review(
    ctx: &Arc<AppCtx>,
    project_path: &str,
    found: &RegisteredWorktree,
) -> Result<Review, ApiError> {
    let (path, branch) = (found.real_path.as_str(), found.branch.as_deref());
    let users = ctx
        .chat
        .chat_manager
        .worktree_users(path)
        .await
        .map_err(|error| ApiError::internal("listing the worktree's chats", error))?;
    let open = users.iter().filter(|user| !user.finished_helper).count();
    let losses = work_lost_by_removal(project_path, path, branch).await;
    let confirmable = losses.iter().all(RemovalLoss::can_be_acknowledged);
    // Nothing can confirm the rest, so what else would go doesn't matter.
    let ignored = match confirmable {
        true => only_here(ctx, project_path, path).await?,
        false => Vec::new(),
    };
    let named = losses
        .iter()
        .map(|loss| describe(loss, branch.unwrap_or_default()));
    let lost: Vec<String> = open_sessions(open)
        .into_iter()
        .chain(named)
        .chain(ignored_files(&ignored))
        .collect();
    let lost = (!lost.is_empty()).then(|| would_lose(&lost, confirmable));
    let identity = match confirmable {
        true => removal_identity(project_path, path, branch).await,
        false => None,
    };
    let token = identity.as_ref().map(|identity| {
        let ids: Vec<&str> = users.iter().map(|user| user.chat_id.as_str()).collect();
        let parts = [
            path,
            branch.unwrap_or_default(),
            &ids.join(","),
            lost.as_deref().unwrap_or_default(),
            &identity.digest,
        ];
        digest(&parts.join("\0"))
    });
    let locked = losses.contains(&RemovalLoss::Locked);
    Ok(Review {
        users,
        lost,
        ignored,
        git_agrees: open == 0 && losses.is_empty(),
        token,
        branch_tip: identity.and_then(|identity| identity.branch_tip),
        locked,
    })
}

fn would_lose(lost: &[String], confirmable: bool) -> String {
    let unconfirmable = if confirmable { "" } else { UNCONFIRMABLE };
    let lost = lost.join("; ");
    format!("Deleting this worktree would lose work: {lost}.{unconfirmable}")
}

/// The ignored files that go although they are nowhere else.
async fn only_here(ctx: &AppCtx, project: &str, worktree: &str) -> Result<Vec<String>, ApiError> {
    let linked = ctx.chat.chat_manager.linked_files_in(worktree).await;
    let linked = linked.map_err(|error| ApiError::Conflict(kept_because(&error)))?;
    let files = changed_copies(project, worktree, &linked).await;
    files.ok_or_else(|| ApiError::Conflict(kept_because(UNLISTED)))
}

fn digest(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// The token that lets a delete skip git's checks after git refused a clean worktree.
fn refused_token(review: &Review) -> Option<String> {
    review
        .token
        .as_ref()
        .map(|token| digest(&format!("{token}\0{GIT_REFUSED}")))
}

/// A refused delete, as the 409 a client answers with `acknowledged: confirmToken`.
pub(super) enum Refusal {
    Api(ApiError),
    Loss {
        message: String,
        token: Option<String>,
    },
}

impl From<ApiError> for Refusal {
    fn from(error: ApiError) -> Self {
        Self::Api(error)
    }
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        match self {
            Self::Api(error) => error.into_response(),
            Self::Loss { message, token } => {
                let body = serde_json::json!({ "success": false, "error": message, "confirmToken": token });
                (StatusCode::CONFLICT, Json(body)).into_response()
            }
        }
    }
}

/// Whether the delete may skip git's checks: only for the exact losses the token names. Ignored
/// files alone need no skipping, unless git refused before.
pub(super) fn forced(review: &Review, acknowledged: Option<&str>) -> Result<bool, Refusal> {
    let matches = |token: Option<String>| token.is_some() && token.as_deref() == acknowledged;
    if review.git_agrees && matches(refused_token(review)) {
        return Ok(true);
    }
    match &review.lost {
        None => Ok(false),
        Some(_) if matches(review.token.clone()) => Ok(!review.git_agrees),
        Some(lost) => Err(Refusal::Loss {
            message: lost.clone(),
            token: review.token.clone(),
        }),
    }
}

/// Fails when anything the first review named changed by the time removal starts.
pub(super) fn unchanged(before: &Review, now: Review) -> Result<Review, Refusal> {
    let readable = before.token.is_some() || before.lost.is_none();
    if readable && before.token == now.token && before.lost == now.lost {
        return Ok(now);
    }
    let message = now.lost.clone().unwrap_or_else(|| CHANGED.to_string());
    Err(Refusal::Loss {
        message,
        token: now.token,
    })
}

/// Removes the worktree, and its branch only at the commit the review read.
/// `BranchKept` when the worktree went but the branch stayed.
pub(super) async fn remove(
    project_path: &str,
    found: &RegisteredWorktree,
    review: &Review,
    linked: LinkedFiles,
    force: bool,
) -> Result<WorktreeRemoval, Refusal> {
    let (path, branch) = (found.real_path.as_str(), found.branch.as_deref());
    if !force {
        let agreed = AgreedLoss {
            linked,
            named: review.ignored.clone(),
        };
        let rule = BranchRule::Copied;
        let kept = remove_worktree_keeping_work(project_path, path, branch, rule, &agreed).await;
        if matches!(kept, WorktreeRemoval::Removed | WorktreeRemoval::BranchKept) {
            return Ok(kept);
        }
        tracing::warn!(path = %path, ?kept, "unforced worktree delete was refused after its checks passed");
        let token = refused_token(review);
        return Err(Refusal::Loss {
            message: GIT_REFUSED.to_string(),
            token,
        });
    }
    let reviewed = match (branch, review.branch_tip.as_deref()) {
        (Some(name), Some(tip)) => Some(BranchAt { name, tip }),
        _ => None,
    };
    remove_worktree(project_path, path, reviewed, review.locked)
        .await
        .map_err(|error| {
            let message = format!("Git did not delete the worktree: {error}");
            Refusal::Api(ApiError::new(StatusCode::CONFLICT, message))
        })
}
