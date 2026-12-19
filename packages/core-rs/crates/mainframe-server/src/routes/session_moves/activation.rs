use super::*;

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

pub(super) async fn ready(
    record: &Staging,
    contents: &Contents,
    reviewed: Option<&str>,
) -> Result<String, ApiError> {
    let checkout = imported(record).await?;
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
            &record.fingerprint,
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
    let latest = mainframe_git::prepare_continuation(&checkout.worktree_path, &advert)
        .await
        .map_err(git_error)?
        .review;
    if latest.manifest.head != checkout.head {
        return Err(conflict(
            "Restore the original commit in the prepared worktree before opening this session.",
        ));
    }
    Ok(latest)
}
