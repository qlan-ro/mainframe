//! A worktree delete refuses to lose work and says what it would lose. It goes
//! ahead only when the caller sends back the token that names those exact
//! losses, and only while they still match it.

use std::sync::Arc;

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use mainframe_chat::WorktreeUser;
use mainframe_services::workspace::{
    RemovalLoss, WorktreeRemoval, get_worktrees, is_worktree_of, removal_identity, remove_worktree,
    remove_worktree_keeping_work, short_branch, work_lost_by_removal,
};
use sha2::{Digest, Sha256};

use super::delete_text::{GIT_REFUSED, describe, open_sessions};
use crate::ctx::AppCtx;
use crate::input_error::InputError;
use crate::respond::ApiError;

pub(super) struct RegisteredWorktree {
    pub real_path: String,
    pub listed_path: String,
    /// The branch the delete may remove: the one the worktree has checked out.
    pub branch: Option<String>,
}

/// The worktree the request names, once it is shown to be this project's linked worktree.
pub(super) async fn registered_worktree(
    project_path: &str,
    worktree_path: &str,
    branch_name: Option<String>,
) -> Result<RegisteredWorktree, ApiError> {
    let real_worktree_path = canonical(worktree_path)
        .await
        .ok_or(InputError::Rejected("Worktree path does not exist"))?;
    if Some(&real_worktree_path) == canonical(project_path).await.as_ref() {
        return Err(InputError::Rejected("Cannot delete the main worktree").into());
    }
    let mut matched = None;
    for wt in get_worktrees(project_path).await {
        // A registered path now resolving elsewhere names a different directory.
        if canonical(&wt.path).await.as_ref() == Some(&real_worktree_path) {
            matched = Some(wt);
        }
    }
    let unregistered = "Worktree path is not a registered worktree of this project";
    let Some(matched) = matched else {
        return Err(InputError::Rejected(unregistered).into());
    };
    if !is_worktree_of(project_path, &real_worktree_path).await {
        return Err(InputError::Rejected(unregistered).into());
    }
    let checked_out = matched.branch.as_deref().map(short_branch);
    if let Some(named) = branch_name.as_deref()
        && checked_out != Some(named)
    {
        let mismatch = "The worktree at this path does not have that branch checked out";
        return Err(ApiError::new(StatusCode::CONFLICT, mismatch));
    }
    Ok(RegisteredWorktree {
        real_path: real_worktree_path,
        listed_path: matched.path,
        branch: checked_out.map(str::to_string),
    })
}

async fn canonical(path: &str) -> Option<String> {
    let real = tokio::fs::canonicalize(path).await.ok()?;
    Some(real.to_string_lossy().into_owned())
}

/// What deleting the worktree now would lose, who runs in it, and the token naming both.
pub(super) struct Review {
    pub users: Vec<WorktreeUser>,
    lost: Option<String>,
    /// `None` when git could not read the losses, so nothing can acknowledge them.
    token: Option<String>,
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
    let losses = work_lost_by_removal(project_path, path, branch).await;
    let mut lost: Vec<String> = open_sessions(users.len()).into_iter().collect();
    lost.extend(
        losses
            .iter()
            .map(|loss| describe(loss, branch.unwrap_or_default())),
    );
    let lost = (!lost.is_empty()).then(|| {
        format!(
            "Deleting this worktree would lose work: {}.",
            lost.join("; ")
        )
    });
    let token = removal_identity(project_path, path, branch)
        .await
        .map(|identity| {
            let ids: Vec<&str> = users.iter().map(|user| user.chat_id.as_str()).collect();
            let parts = [
                path,
                branch.unwrap_or_default(),
                &ids.join(","),
                lost.as_deref().unwrap_or_default(),
                &identity,
            ];
            digest(&parts.join("\0"))
        });
    let locked = losses.contains(&RemovalLoss::Locked);
    Ok(Review {
        users,
        lost,
        token,
        locked,
    })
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

/// Whether the delete may skip git's checks: only for the exact losses the token names.
pub(super) fn forced(review: &Review, acknowledged: Option<&str>) -> Result<bool, Refusal> {
    let matches = |token: Option<String>| token.is_some() && token.as_deref() == acknowledged;
    match &review.lost {
        None => Ok(matches(refused_token(review))),
        Some(_) if matches(review.token.clone()) => Ok(true),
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
    let message = now.lost.clone().unwrap_or_else(|| {
        "The worktree changed while it was being deleted, so it was kept.".to_string()
    });
    Err(Refusal::Loss {
        message,
        token: now.token,
    })
}

pub(super) async fn remove(
    project_path: &str,
    found: &RegisteredWorktree,
    review: &Review,
    force: bool,
) -> Result<(), Refusal> {
    let (path, branch) = (found.real_path.as_str(), found.branch.as_deref());
    if !force {
        let kept = remove_worktree_keeping_work(project_path, path, branch).await;
        if matches!(kept, WorktreeRemoval::Removed | WorktreeRemoval::BranchKept) {
            return Ok(());
        }
        tracing::warn!(path = %path, ?kept, "unforced worktree delete was refused after its checks passed");
        let token = refused_token(review);
        return Err(Refusal::Loss {
            message: GIT_REFUSED.to_string(),
            token,
        });
    }
    remove_worktree(project_path, path, branch, review.locked)
        .await
        .map_err(|error| {
            let message = format!("Git did not delete the worktree: {error}");
            Refusal::Api(ApiError::new(StatusCode::CONFLICT, message))
        })
}
