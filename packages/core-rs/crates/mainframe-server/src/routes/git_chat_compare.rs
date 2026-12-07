use super::*;
use crate::bounded_read::{self, MIB, ReadError, TEXT_LIMIT};
use crate::routes::git::{diff_too_large, read_diff_blob};

pub(super) async fn compute_diff_since_main(
    ctx: &AppCtx,
    base_path: &str,
    files: Option<&[String]>,
) -> Result<Value, Response> {
    let svc = ctx.core.git.for_project(base_path.to_string());
    let git_error = |err: GitServiceError| {
        tracing::error!(error = %err, base_path, "Failed to get diff since main");
        fail(StatusCode::BAD_REQUEST, git_error_message(&err))
    };
    let Some(bi) = svc.detect_base_branch().await.map_err(git_error)? else {
        return Ok(json!({ "diffs": {}, "baseBranch": null, "mergeBase": null }));
    };

    let mut name_status_args = vec!["--name-status".to_string(), bi.merge_base.clone()];
    if let Some(files) = files {
        name_status_args.push("--".to_string());
        name_status_args.extend(files.iter().cloned());
    }
    let changed = parse_diff_name_status(&svc.diff(&name_status_args).await.map_err(git_error)?);

    let mut remaining = 16 * MIB;
    let mut diffs = Map::new();
    for entry in changed {
        let main = if entry.status.starts_with('A') {
            String::new()
        } else {
            let key = entry.old_path.as_deref().unwrap_or(&entry.path);
            let object = format!("{}:{key}", bi.merge_base);
            let text = read_diff_blob(&svc, &object, remaining.min(TEXT_LIMIT)).await?;
            remaining -= text.len() as u64;
            text
        };
        let worktree =
            comparison_worktree(base_path, &entry.path, &entry.status, &mut remaining).await?;
        diffs.insert(entry.path, json!({ "main": main, "worktree": worktree }));
    }
    Ok(json!({ "diffs": diffs, "baseBranch": bi.base_branch, "mergeBase": bi.merge_base }))
}

async fn comparison_worktree(
    base_path: &str,
    path: &str,
    status: &str,
    remaining: &mut u64,
) -> Result<String, Response> {
    if status.starts_with('D') {
        return Ok(String::new());
    }
    let Some(resolved) = resolve_and_validate_path(base_path, path).await else {
        return Ok(String::new());
    };
    match bounded_read::read(&resolved, (*remaining).min(TEXT_LIMIT)).await {
        Ok(bytes) => {
            *remaining -= bytes.len() as u64;
            Ok(String::from_utf8(bytes).unwrap_or_else(|_| String::new()))
        }
        Err(ReadError::TooLarge) => Err(diff_too_large()),
        Err(ReadError::NotRegular) => Ok(String::new()),
        Err(ReadError::Io(err)) if err.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(err) => Err(internal_error("Failed to read comparison file", &err)),
    }
}
