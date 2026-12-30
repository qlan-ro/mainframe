//! Commit and continue-rebase: both act only on the changes the client listed.

use mainframe_git::GitServiceError;
use serde_json::json;

use super::*;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommitBody {
    message: String,
    tree_state: String,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ContinueRebaseBody {
    tree_state: String,
}

pub(super) async fn commit(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
    body: Bytes,
) -> Response {
    let (path, val) = match resolve(&ctx, &id, &q, &body).await {
        Ok(v) => v,
        Err(r) => return r.into_response(),
    };
    let data: CommitBody = match body_of(val) {
        Ok(d) => d,
        Err(m) => return fail_with(&m),
    };
    if data.message.is_empty() {
        return fail(StatusCode::BAD_REQUEST, "Commit message cannot be empty");
    }
    let git = ctx.core.git.for_project(path);
    match git.commit_all(&data.message, &data.tree_state).await {
        Ok(commit) => ok(json!({ "commit": commit, "canUndo": git.can_undo(&commit).await })),
        Err(e) => refusal(e, "commit"),
    }
}

#[derive(Debug, Deserialize)]
struct UndoBody {
    commit: String,
}

pub(super) async fn undo_commit(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
    body: Bytes,
) -> Response {
    let (path, val) = match resolve(&ctx, &id, &q, &body).await {
        Ok(v) => v,
        Err(r) => return r.into_response(),
    };
    let UndoBody { commit } = match body_of(val) {
        Ok(d) => d,
        Err(m) => return fail_with(&m),
    };
    if commit.len() < 40 || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return fail(StatusCode::BAD_REQUEST, "commit must be a full commit id");
    }
    match ctx.core.git.for_project(path).undo_commit(&commit).await {
        Ok(()) => ok_empty(),
        Err(e) => refusal(e, "undo commit"),
    }
}

pub(super) async fn continue_rebase(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
    body: Bytes,
) -> Response {
    let (path, val) = match resolve(&ctx, &id, &q, &body).await {
        Ok(v) => v,
        Err(r) => return r.into_response(),
    };
    let data: ContinueRebaseBody = match body_of(val) {
        Ok(d) => d,
        Err(m) => return fail_with(&m),
    };
    let git = ctx.core.git.for_project(path);
    match git.continue_rebase(&data.tree_state).await {
        Ok(result) => ok(result),
        Err(e) => refusal(e, "continueRebase"),
    }
}

/// 409 when the checkout is not in the state the client acted on, otherwise
/// the usual git failure.
fn refusal(err: GitServiceError, label: &str) -> Response {
    match err {
        GitServiceError::TreeChanged
        | GitServiceError::CommitNotNewest
        | GitServiceError::CommitPushed
        | GitServiceError::CommitIsMerge
        | GitServiceError::CommitOnNoBranch
        | GitServiceError::RebaseInProgress
        | GitServiceError::NoRebaseInProgress => fail(StatusCode::CONFLICT, err.to_string()),
        err => git_empty(Err(err), label),
    }
}
