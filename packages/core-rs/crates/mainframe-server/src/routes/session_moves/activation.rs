use super::*;
use mainframe_db::person_handoffs;
use mainframe_git::check_out_branch;
use mainframe_types::{
    chat::{Chat, NewChat},
    private_fork::{MovedCheckout, NewPrivateFork},
    session_move::NextStepOutcome,
};

async fn imported(record: &Staging) -> Result<mainframe_git::ImportedContinuation, ApiError> {
    let state = continuation_status(&target(record), &record.fingerprint)
        .await
        .map_err(git_error)?;
    let ContinuationStatus::Ready(imported) = state else {
        return Err(conflict(
            "The prepared worktree is unavailable. Check the destination.",
        ));
    };
    Ok(imported)
}

pub(in crate::routes::session_moves) async fn review(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: RequestJson<Receipt>,
) -> Result<Response, ApiError> {
    let receipt = body.0?;
    let _guard = ctx.chat.chat_manager.lock_project_folders(&project).await;
    let record = read(&ctx, &project, &receipt)
        .await?
        .ok_or_else(|| conflict("This move was not prepared."))?;
    let contents = record
        .contents
        .as_ref()
        .ok_or_else(|| conflict("The continuation is already open."))?;
    let checkout = imported(&record).await?;
    let latest = snapshot(&checkout, contents).await?;
    Ok(ok(
        serde_json::json!({"git":latest,"path":checkout.worktree_path}),
    ))
}

async fn ready(
    checkout: mainframe_git::ImportedContinuation,
    contents: &Contents,
    fingerprint: &str,
    reviewed: Option<&str>,
) -> Result<String, ApiError> {
    if let Some(accepted) = reviewed {
        let latest = snapshot(&checkout, contents).await?;
        if latest.manifest.fingerprint != accepted {
            return Err(conflict(
                "The prepared files changed again. Review them before continuing.",
            ));
        }
    } else {
        check_files(
            &checkout.worktree_path,
            &contents.base,
            &contents.format,
            fingerprint,
        )
        .await?;
    }
    checkout
        .worktree_path
        .into_os_string()
        .into_string()
        .map_err(|_| invalid("Unsupported folder name."))
}

async fn snapshot(
    checkout: &mainframe_git::ImportedContinuation,
    contents: &Contents,
) -> Result<mainframe_git::ContinuationReview, ApiError> {
    let advert = DestinationAdvert {
        object_format: contents.format.clone(),
        tips: vec![contents.base.clone()],
    };
    let latest = mainframe_git::review_checkout(&checkout.worktree_path, &advert)
        .await
        .map_err(git_error)?;
    if latest.manifest.head != checkout.head {
        return Err(conflict(
            "Restore the original commit in the prepared worktree before opening this session.",
        ));
    }
    Ok(latest)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(in crate::routes::session_moves) struct Activate {
    move_id: String,
    fingerprint: String,
    reviewed_fingerprint: Option<String>,
}

pub(in crate::routes::session_moves) async fn activate(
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
    // Its own task, so a client that goes away can't lose a claimed next step.
    let activated = tokio::spawn(async move {
        let chat = open(&ctx, &project, &receipt, reviewed_fingerprint.as_deref()).await?;
        let (move_id, chat_id) = (receipt.move_id, chat.id.clone());
        let next_step = next_step::deliver(ctx, project, move_id, chat_id).await?;
        Ok(ok(Activated { chat, next_step }))
    });
    activated.await.unwrap_or_else(|error| {
        tracing::error!(%error, "activating a move stopped");
        Err(conflict("Couldn’t open this session. Try again."))
    })
}

/// A client opens a handed-over chat only after Cloud completed the offer. A copy
/// without its worktree is never marked, or nothing could replace it any more.
async fn remember_completed(ctx: &AppCtx, project: &str, move_id: &str) -> Result<(), ApiError> {
    let (project, move_id) = (project.to_owned(), move_id.to_owned());
    let mark = move |db: &mainframe_db::DatabaseManager| {
        person_handoffs::completed(db.connection(), &project, &move_id)
    };
    Ok(ctx.core.db.call(mark).await?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Activated {
    #[serde(flatten)]
    chat: Chat,
    #[serde(skip_serializing_if = "Option::is_none")]
    next_step: Option<NextStepOutcome>,
}

/// The chat of this move, created on the first call and returned on every other.
async fn open(
    ctx: &AppCtx,
    project: &str,
    receipt: &Receipt,
    reviewed: Option<&str>,
) -> Result<Chat, ApiError> {
    let manager = &ctx.chat.chat_manager;
    let _guard = manager.lock_project_folders(project).await;
    let record = read(ctx, project, receipt)
        .await?
        .ok_or_else(|| conflict("This move was not prepared."))?;
    if let Some(id) = record.chat_id {
        return manager.get_chat(&id).ok_or_else(ApiError::chat_not_found);
    }
    let data = record
        .contents
        .as_ref()
        .ok_or_else(|| conflict("Missing conversation."))?;
    require_adapter(ctx, &data.adapter_id)?;
    let checkout = imported(&record).await?;
    remember_completed(ctx, project, &receipt.move_id).await?;
    let worktree_path = ready(checkout, data, &record.fingerprint, reviewed).await?;
    let branch = match &record.branch {
        Some(name) => Some(
            check_out_branch(&target(&record), name)
                .await
                .map_err(git_error)?,
        ),
        None => None,
    };
    let new_chat = NewChat {
        project_id: project.to_owned(),
        adapter_id: data.adapter_id.clone(),
        bound_project_path: Some(record.root),
        ..NewChat::default()
    };
    let fork = NewPrivateFork {
        request_id: format!("move:{}", receipt.move_id),
        title: data.title.clone(),
        rows: data.rows.clone(),
        continuation: Some(MovedCheckout {
            move_id: receipt.move_id.clone(),
            worktree_path,
            branch,
        }),
    };
    let outcome = manager
        .create_private_fork(new_chat, &fork)
        .await
        .map_err(|e| ApiError::from_domain(&e))?;
    Ok(outcome.chat)
}

pub(in crate::routes::session_moves) async fn discard(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: RequestJson<Receipt>,
) -> Result<Response, ApiError> {
    Ok(ok(drop_copy(&ctx, &project, body.0?).await?))
}

/// Removes a prepared copy and its files. False when there is none.
pub(in crate::routes::session_moves) async fn drop_copy(
    ctx: &AppCtx,
    project: &str,
    receipt: Receipt,
) -> Result<bool, ApiError> {
    transfer::forget(ctx, &receipt.move_id).await;
    unprepare(ctx, project, receipt).await
}

/// [`drop_copy`] that leaves what arrived, to prepare it again or elsewhere.
pub(in crate::routes::session_moves) async fn unprepare(
    ctx: &AppCtx,
    project: &str,
    receipt: Receipt,
) -> Result<bool, ApiError> {
    let _guard = ctx.chat.chat_manager.lock_project_folders(project).await;
    let Some(record) = read(ctx, project, &receipt).await? else {
        return Ok(false);
    };
    let data = record
        .contents
        .as_ref()
        .ok_or_else(|| conflict("An active continuation can’t be discarded."))?;
    discard_continuation(&target(&record), &data.base, &record.fingerprint)
        .await
        .map_err(git_error)?;
    let project = project.to_owned();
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
    Ok(removed)
}
