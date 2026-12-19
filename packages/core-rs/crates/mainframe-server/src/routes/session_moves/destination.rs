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
    ContinuationManifest, ContinuationPayload, ContinuationStatus, ContinuationTarget,
    DestinationAdvert, advertise_destination, continuation_status, discard_continuation,
    import_continuation, recheck_source,
};
use mainframe_types::{
    chat::NewChat,
    private_fork::{
        ForkRow, IMPORTED_HISTORY_ADAPTER_ID, MAX_FORK_BODY_BYTES, MAX_FORK_ROWS, NewPrivateFork,
        completed_turns,
    },
};
#[path = "staging.rs"]
mod staging;
use staging::{read, register, target};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Stage {
    move_id: String,
    adapter_id: String,
    title: String,
    rows: Vec<ForkRow>,
    manifest: ContinuationManifest,
    bundle: String,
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
    let bundle = STANDARD
        .decode(body.bundle)
        .map_err(|_| invalid("Invalid Git bundle."))?;
    let _guard = ctx.chat.chat_manager.lock_project_folders(&project).await;
    let destination = register(&ctx, project, &receipt, contents).await?;
    match continuation_status(&destination, &receipt.fingerprint)
        .await
        .map_err(git_error)?
    {
        ContinuationStatus::Absent => {
            let payload = ContinuationPayload {
                manifest: body.manifest,
                bundle,
            };
            import_continuation(&destination, &payload, &receipt.fingerprint)
                .await
                .map_err(git_error)?;
        }
        ContinuationStatus::Ready(imported) => {
            check_files(
                &imported.worktree_path,
                &body.manifest.base,
                &body.manifest.object_format,
                &receipt.fingerprint,
            )
            .await?;
        }
        ContinuationStatus::Incomplete { .. } => {
            return Err(conflict("The destination folder is already in use."));
        }
    }
    Ok(ok(receipt))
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

async fn ready(record: &Staging, contents: &Contents) -> Result<String, ApiError> {
    let state = continuation_status(&target(record), &record.fingerprint)
        .await
        .map_err(git_error)?;
    let ContinuationStatus::Ready(imported) = state else {
        return Err(conflict(
            "The prepared worktree is unavailable. Check the destination.",
        ));
    };
    check_files(
        &imported.worktree_path,
        &contents.base,
        &contents.format,
        &record.fingerprint,
    )
    .await?;
    imported
        .worktree_path
        .into_os_string()
        .into_string()
        .map_err(|_| invalid("Unsupported folder name."))
}

pub(super) async fn activate(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: RequestJson<Receipt>,
) -> Result<Response, ApiError> {
    let receipt = body.0?;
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
    let path = ready(&record, data).await?;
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
