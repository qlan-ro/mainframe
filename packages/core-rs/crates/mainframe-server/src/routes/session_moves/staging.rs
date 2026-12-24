use super::*;
use mainframe_types::settings::GeneralConfig;
use std::path::PathBuf;
pub(in crate::routes::session_moves) async fn read(
    ctx: &AppCtx,
    project: &str,
    receipt: &Receipt,
) -> Result<Option<Staging>, ApiError> {
    receipt.check()?;
    let key = receipt.move_id.clone();
    let p = project.to_owned();
    let record = ctx
        .core
        .db
        .call(move |db| continuations::find(db.connection(), &p, &key))
        .await?;
    if record
        .as_ref()
        .is_some_and(|r| r.fingerprint != receipt.fingerprint)
    {
        return Err(conflict("This move has a different checkout."));
    }
    Ok(record)
}

pub(in crate::routes::session_moves) fn target(record: &Staging) -> ContinuationTarget {
    ContinuationTarget {
        repo_root: PathBuf::from(&record.root),
        worktree_dir: record.worktree_dir.clone(),
        move_id: record.move_id.clone(),
    }
}

/// What the member sends for after the import: neither changes the imported files.
pub(super) struct Arrival {
    pub(super) branch: Option<String>,
    pub(super) next_step: Option<String>,
    pub(super) offer: Option<Offer>,
}

pub(super) async fn register(
    ctx: &AppCtx,
    project: String,
    receipt: &Receipt,
    contents: Contents,
    arrival: Arrival,
) -> Result<ContinuationTarget, ApiError> {
    let root = ctx.require_project(&project).await?.path;
    if let Some(record) = read(ctx, &project, receipt).await? {
        if record.root != root
            || record.contents.as_ref() != Some(&contents)
            || record.branch != arrival.branch
            || record.next_step != arrival.next_step
            || record.offer != arrival.offer
        {
            return Err(conflict(
                "This move already exists with different details or has finished.",
            ));
        }
        return Ok(target(&record));
    }
    let worktree_dir = ctx
        .core
        .db
        .call(|db| db.settings.get("general", "worktreeDir"))
        .await?
        .unwrap_or_else(|| GeneralConfig::default().worktree_dir);
    let record = Staging {
        move_id: receipt.move_id.clone(),
        project_id: project,
        root,
        worktree_dir,
        fingerprint: receipt.fingerprint.clone(),
        branch: arrival.branch,
        next_step: arrival.next_step,
        contents: Some(contents),
        chat_id: None,
        offer: arrival.offer,
    };
    let destination = target(&record);
    if !matches!(
        continuation_status(&destination, &record.fingerprint)
            .await
            .map_err(git_error)?,
        ContinuationStatus::Absent
    ) {
        return Err(conflict("The destination folder is already in use."));
    }
    ctx.core
        .db
        .call(move |db| continuations::stage(db.connection(), &record))
        .await?;
    Ok(destination)
}
