use super::*;
use crate::{
    respond::ok,
    routes::{body::RequestJson, project_bots::require_adapter},
};
use axum::{
    extract::{Path, State},
    response::Response,
};
use mainframe_db::continuations::{self, Contents, Offer, Staging};
use mainframe_git::{
    ContinuationManifest, ContinuationPayload, ContinuationStatus, ContinuationTarget,
    DestinationAdvert, advertise_destination, continuation_status, discard_continuation,
    fetch_destination, import_continuation, is_branch_name, recheck_source,
};
use mainframe_services::workspace::hide_worktree_dir;
use mainframe_types::{
    moved_state::MovedState,
    private_fork::{
        ForkRow, IMPORTED_HISTORY_ADAPTER_ID, MAX_FORK_BODY_BYTES, MAX_FORK_ROWS, completed_turns,
    },
    session_move::{MAX_MOVE_NEXT_STEP_CHARS, MoveFetch},
};
#[path = "staging.rs"]
mod staging;
use staging::{Arrival, register};
pub(super) use staging::{read, target};

const MAX_BRANCH_CHARS: usize = 255;
const MAX_NAME_CHARS: usize = 200;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Stage {
    pub(super) move_id: String,
    pub(super) adapter_id: String,
    pub(super) title: String,
    pub(super) rows: Vec<ForkRow>,
    pub(super) manifest: ContinuationManifest,
    pub(super) branch: Option<String>,
    pub(super) next_step: Option<String>,
    /// The link of the owner's own worker the chat leaves.
    pub(super) source: Option<String>,
    /// What it keeps. A worker that doesn't send it leaves a chat that asks first.
    pub(super) state: Option<MovedState>,
    /// The new files its owner left out, by the review's `git.leftOut`.
    #[serde(default)]
    pub(super) left_out: Vec<String>,
    /// Never read from a request: an arrived hand-off brings it here, others in `state`.
    #[serde(skip)]
    pub(super) task_key: Option<String>,
    /// Never read from a request: only an arrived hand-off has one.
    #[serde(skip)]
    pub(super) offer: Option<Offer>,
}

#[derive(Serialize)]
struct Advertised {
    #[serde(flatten)]
    advert: DestinationAdvert,
    fetch: MoveFetch,
}

/// Fetches first, so the source sends only what no remote already has.
pub(super) async fn advertise(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    Path(project): Path<String>,
) -> Result<Response, ApiError> {
    let root = ctx.require_project(&project).await?.path;
    let root = std::path::Path::new(&root);
    let fetch = fetch_destination(root, &services.network)
        .await
        .map_err(git_error)?;
    let advert = advertise_destination(root).await.map_err(git_error)?;
    Ok(ok(Advertised { advert, fetch }))
}

fn validate(ctx: &AppCtx, body: &Stage) -> Result<Contents, ApiError> {
    if body.adapter_id == IMPORTED_HISTORY_ADAPTER_ID {
        return Err(invalid("Choose an installed provider."));
    }
    require_adapter(ctx, &body.adapter_id)?;
    let title = body.title.trim();
    if title.is_empty()
        || title.chars().count() > 200
        || body.rows.len() > MAX_FORK_ROWS
        || serde_json::to_vec(&body.rows)
            .map_err(|_| invalid("Invalid conversation."))?
            .len()
            > MAX_FORK_BODY_BYTES
    {
        return Err(invalid(
            "Check the session title and size of the conversation.",
        ));
    }
    let too_long = |text: &Option<String>, max| {
        text.as_ref()
            .is_some_and(|text| text.trim().is_empty() || text.chars().count() > max)
    };
    if too_long(&body.branch, MAX_BRANCH_CHARS)
        || too_long(&body.next_step, MAX_MOVE_NEXT_STEP_CHARS)
    {
        return Err(invalid("Check the branch name and the next step."));
    }
    if too_long(&body.source, MAX_NAME_CHARS) {
        return Err(invalid("Check the worker this chat comes from."));
    }
    let rows = completed_turns(&body.rows);
    if rows.is_empty() || rows.len() != body.rows.len() {
        return Err(invalid("Move a conversation with completed turns only."));
    }
    check_left_out(&body.left_out)?;
    if let Some(state) = &body.state {
        state::check(state, rows.len())?;
    }
    Ok(Contents {
        base: body.manifest.base.clone(),
        format: body.manifest.object_format.clone(),
        title: title.to_owned(),
        adapter_id: body.adapter_id.clone(),
        rows,
        source: body.source.clone(),
        state: body.state.clone(),
        task_key: body.task_key.clone(),
        left_out: body.left_out.clone(),
    })
}

pub(super) async fn stage(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: RequestJson<Stage>,
) -> Result<Response, ApiError> {
    Ok(ok(place_copy(ctx, project, body.0?).await?))
}

/// Prepares the worktree of a move. Repeating it with the same details succeeds.
pub(super) async fn place_copy(
    ctx: Arc<AppCtx>,
    project: String,
    body: Stage,
) -> Result<Receipt, ApiError> {
    let receipt = Receipt {
        move_id: body.move_id.clone(),
        fingerprint: body.manifest.fingerprint.clone(),
    };
    receipt.check()?;
    let contents = validate(&ctx, &body)?;
    if let Some(branch) = &body.branch
        && !is_branch_name(branch).await.map_err(git_error)?
    {
        return Err(invalid("Check the branch name and the next step."));
    }
    let arrival = Arrival {
        branch: body.branch.clone(),
        next_step: body.next_step.clone(),
        offer: body.offer,
    };
    let manifest = body.manifest;
    // Its own task, so a client that goes away can't stop an import halfway.
    let staged = tokio::spawn(async move {
        let _guard = ctx.chat.chat_manager.lock_project_folders(&project).await;
        let destination = register(&ctx, project, &receipt, contents, arrival).await?;
        let payload = transfer::uploaded(&ctx, &receipt.move_id).await?;
        place(&destination, &manifest, payload.as_ref()).await?;
        transfer::forget(&ctx, &receipt.move_id).await;
        Ok(receipt)
    });
    staged.await.unwrap_or_else(|error| {
        tracing::error!(%error, "staging a move stopped");
        Err(conflict("Couldn’t prepare this checkout."))
    })
}

/// Imports `payload` at `destination`, or checks the copy an earlier attempt
/// finished, which needs no payload. One it left unfinished is imported again.
pub(super) async fn place(
    destination: &ContinuationTarget,
    manifest: &ContinuationManifest,
    payload: Option<&ContinuationPayload>,
) -> Result<(), ApiError> {
    let fingerprint = &manifest.fingerprint;
    let status = continuation_status(destination, fingerprint)
        .await
        .map_err(git_error)?;
    if let ContinuationStatus::Ready(imported) = status {
        let (path, format) = (&imported.worktree_path, &manifest.object_format);
        return check_files(path, &manifest.base, format, fingerprint).await;
    }
    let payload = payload
        .filter(|payload| payload.manifest == *manifest)
        .ok_or_else(|| conflict("The files for this move haven’t arrived. Send them again."))?;
    if let ContinuationStatus::Incomplete { .. } = status {
        discard_continuation(destination, &manifest.base, fingerprint)
            .await
            .map_err(git_error)?;
    }
    let root = destination.repo_root.to_string_lossy();
    hide_worktree_dir(&root, &destination.worktree_dir).await;
    import_continuation(destination, payload, fingerprint)
        .await
        .map_err(git_error)?;
    Ok(())
}

async fn check_files(
    path: &std::path::Path,
    base: &str,
    format: &str,
    fingerprint: &str,
) -> Result<(), ApiError> {
    let advert = DestinationAdvert {
        object_format: format.to_owned(),
        tips: vec![base.to_owned()],
    };
    recheck_source(path, &advert, &[], fingerprint)
        .await
        .map_err(git_error)
}

#[path = "activation.rs"]
mod activation;
pub(super) use activation::{activate, discard, drop_copy, review, unprepare};
