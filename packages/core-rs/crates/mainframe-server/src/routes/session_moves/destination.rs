use super::*;
use crate::{
    respond::ok,
    routes::{body::RequestJson, project_bots::require_adapter},
};
use axum::{
    extract::{Path, State},
    response::Response,
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use mainframe_db::continuations::{self, Contents, Staging};
use mainframe_git::{
    BundleFile, ContinuationManifest, ContinuationPayload, ContinuationStatus, ContinuationTarget,
    DestinationAdvert, advertise_destination, continuation_status, discard_continuation,
    import_continuation, recheck_source,
};
use mainframe_types::{
    chat::NewChat,
    private_fork::{
        ForkRow, IMPORTED_HISTORY_ADAPTER_ID, MAX_FORK_BODY_BYTES, MAX_FORK_ROWS, NewPrivateFork,
        completed_turns,
    },
    session_move::MAX_MOVE_NEXT_STEP_CHARS,
};
#[path = "staging.rs"]
mod staging;
use staging::{Arrival, read, register, target};

const MAX_BRANCH_CHARS: usize = 255;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Stage {
    move_id: String,
    adapter_id: String,
    title: String,
    rows: Vec<ForkRow>,
    manifest: ContinuationManifest,
    bundle: String,
    branch: Option<String>,
    next_step: Option<String>,
}

pub(super) async fn advertise(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
) -> Result<Response, ApiError> {
    let root = ctx.require_project(&project).await?.path;
    Ok(ok(advertise_destination(std::path::Path::new(&root))
        .await
        .map_err(git_error)?))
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
    let rows = completed_turns(&body.rows);
    if rows.is_empty() || rows.len() != body.rows.len() {
        return Err(invalid("Move a conversation with completed turns only."));
    }
    Ok(Contents {
        base: body.manifest.base.clone(),
        format: body.manifest.object_format.clone(),
        title: title.to_owned(),
        adapter_id: body.adapter_id.clone(),
        rows,
    })
}

pub(super) async fn stage(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: RequestJson<Stage>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    let receipt = Receipt {
        move_id: body.move_id.clone(),
        fingerprint: body.manifest.fingerprint.clone(),
    };
    receipt.check()?;
    let contents = validate(&ctx, &body)?;
    let arrival = Arrival {
        branch: body.branch.clone(),
        next_step: body.next_step.clone(),
    };
    let bundle = STANDARD
        .decode(body.bundle)
        .map_err(|_| invalid("Invalid Git bundle."))?;
    let bundle = BundleFile::temporary(&bundle[..])
        .await
        .map_err(git_error)?;
    let payload = ContinuationPayload {
        manifest: body.manifest,
        bundle,
    };
    // Its own task, so a client that goes away can't stop an import halfway.
    let staged = tokio::spawn(async move {
        let _guard = ctx.chat.chat_manager.lock_project_folders(&project).await;
        let destination = register(&ctx, project, &receipt, contents, arrival).await?;
        place(&destination, &payload, &receipt.fingerprint).await?;
        Ok(ok(receipt))
    });
    staged.await.unwrap_or_else(|error| {
        tracing::error!(%error, "staging a move stopped");
        Err(conflict("Couldn’t prepare this checkout."))
    })
}

/// Imports `payload` at `destination`, or checks the copy an earlier attempt
/// finished. One it left unfinished is imported again.
async fn place(
    destination: &ContinuationTarget,
    payload: &ContinuationPayload,
    fingerprint: &str,
) -> Result<(), ApiError> {
    let manifest = &payload.manifest;
    let status = continuation_status(destination, fingerprint)
        .await
        .map_err(git_error)?;
    if let ContinuationStatus::Ready(imported) = status {
        let (path, format) = (&imported.worktree_path, &manifest.object_format);
        return check_files(path, &manifest.base, format, fingerprint).await;
    }
    if let ContinuationStatus::Incomplete { .. } = status {
        discard_continuation(destination, &manifest.base, fingerprint)
            .await
            .map_err(git_error)?;
    }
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
    recheck_source(path, &advert, fingerprint)
        .await
        .map_err(git_error)
}

#[path = "activation.rs"]
mod activation;
use activation::ready;
pub(super) use activation::review;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Activate {
    move_id: String,
    fingerprint: String,
    reviewed_fingerprint: Option<String>,
}

pub(super) async fn activate(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: RequestJson<Activate>,
) -> Result<Response, ApiError> {
    let Activate {
        move_id,
        fingerprint,
        reviewed_fingerprint,
    } = body.0?;
    let receipt = Receipt {
        move_id,
        fingerprint,
    };
    let manager = &ctx.chat.chat_manager;
    let _guard = manager.lock_project_folders(&project).await;
    let record = read(&ctx, &project, &receipt)
        .await?
        .ok_or_else(|| conflict("This move was not prepared."))?;
    if let Some(id) = record.chat_id {
        return Ok(ok(manager
            .get_chat(&id)
            .ok_or_else(ApiError::chat_not_found)?));
    }
    let data = record
        .contents
        .as_ref()
        .ok_or_else(|| conflict("Missing conversation."))?;
    require_adapter(&ctx, &data.adapter_id)?;
    let path = ready(&record, data, reviewed_fingerprint.as_deref()).await?;
    let new_chat = NewChat {
        project_id: project,
        adapter_id: data.adapter_id.clone(),
        bound_project_path: Some(record.root),
        ..NewChat::default()
    };
    let fork = NewPrivateFork {
        request_id: format!("move:{}", receipt.move_id),
        title: data.title.clone(),
        rows: data.rows.clone(),
        continuation: Some((receipt.move_id, path)),
    };
    let outcome = manager
        .create_private_fork(new_chat, &fork)
        .await
        .map_err(|e| ApiError::from_domain(&e))?;
    Ok(ok(outcome.chat))
}

pub(super) async fn discard(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: RequestJson<Receipt>,
) -> Result<Response, ApiError> {
    let receipt = body.0?;
    let _guard = ctx.chat.chat_manager.lock_project_folders(&project).await;
    let Some(record) = read(&ctx, &project, &receipt).await? else {
        return Ok(ok(false));
    };
    let data = record
        .contents
        .as_ref()
        .ok_or_else(|| conflict("An active continuation can’t be discarded."))?;
    discard_continuation(&target(&record), &data.base, &record.fingerprint)
        .await
        .map_err(git_error)?;
    let removed = ctx
        .core
        .db
        .call(move |db| {
            continuations::discard(
                db.connection(),
                &project,
                &receipt.move_id,
                &receipt.fingerprint,
            )
        })
        .await?;
    Ok(ok(removed))
}
