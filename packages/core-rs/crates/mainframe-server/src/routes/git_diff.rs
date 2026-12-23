use super::*;
use crate::bounded_read::{self, ReadError, TEXT_LIMIT};
use crate::own_files::OwnFiles;
use crate::respond::fail;
use mainframe_runtime::fs::resolve_and_validate_path;

/// `source` is validated (rejects a non-`git` value with 400) but never branched
/// on; the response hardcodes `source: "git"`.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct GitDiffQuery {
    chat_id: Option<String>,
    folder: Option<String>,
    file: Option<String>,
    old_path: Option<String>,
    source: Option<String>,
    base: Option<String>,
}

/// `GET /api/projects/:id/git/diff`.
pub(super) async fn diff(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<GitDiffQuery>,
) -> Response {
    if let Some(source) = &q.source
        && source != "git"
    {
        return fail(StatusCode::BAD_REQUEST, "Invalid source");
    }
    let base_path =
        match resolve_git_path(&ctx, &id, q.chat_id.as_deref(), q.folder.as_deref()).await {
            Ok(p) => p,
            Err(e) => return e.into_response(),
        };

    let svc = ctx.core.git.for_project(base_path.clone());
    let base = match q.base {
        Some(base) if base.is_empty() || base.starts_with('-') => {
            return fail(StatusCode::BAD_REQUEST, "Invalid diff base");
        }
        Some(base) => match svc.rev_parse(&format!("{base}^{{commit}}")).await {
            Ok(commit) => Some(commit),
            Err(_) => return fail(StatusCode::BAD_REQUEST, "Invalid diff base"),
        },
        None => None,
    };
    render_diff(
        &ctx.core.own_files,
        &svc,
        &base_path,
        q.file,
        q.old_path,
        base,
    )
    .await
}

async fn render_diff(
    own: &OwnFiles,
    svc: &mainframe_git::GitService,
    base_path: &str,
    file: Option<String>,
    old_path: Option<String>,
    base: Option<String>,
) -> Response {
    let diff_args: Vec<String> = match (&file, &base) {
        (Some(f), Some(b)) => vec![format!("{b}..HEAD"), "--".into(), f.clone()],
        (Some(f), None) => vec!["--".into(), f.clone()],
        (None, Some(b)) => vec![format!("{b}..HEAD")],
        (None, None) => vec![],
    };
    let diff = match svc.diff(&diff_args).await {
        Ok(d) => d,
        Err(e) => {
            if !is_not_git_repo_err(&e) {
                tracing::warn!(error = %e, base_path, file = ?file, "Failed to compute git diff");
            }
            return ok(json!({ "diff": "", "original": "", "modified": "", "source": "git" }));
        }
    };

    let Some(file) = file else {
        return ok(json!({ "diff": diff, "original": "", "modified": "", "source": "git" }));
    };
    match diff_sides(own, svc, base_path, &file, old_path.as_deref(), base).await {
        Ok((original, modified)) => {
            ok(json!({ "diff": diff, "original": original, "modified": modified, "source": "git" }))
        }
        Err(response) => response,
    }
}

async fn diff_sides(
    own: &OwnFiles,
    svc: &mainframe_git::GitService,
    base_path: &str,
    file: &str,
    old_path: Option<&str>,
    base: Option<String>,
) -> Result<(String, String), Response> {
    let Some(resolved) = resolve_and_validate_path(base_path, file).await else {
        return Err(fail(StatusCode::FORBIDDEN, "Path outside project"));
    };
    own.check(&resolved)
        .await
        .map_err(IntoResponse::into_response)?;
    let modified = match bounded_read::read(&resolved, TEXT_LIMIT).await {
        Ok(bytes) => String::from_utf8(bytes).unwrap_or_else(|_| String::new()),
        Err(ReadError::TooLarge) => return Err(diff_too_large()),
        Err(ReadError::NotRegular) => submodule_text(svc.checked_out_submodule(file).await),
        Err(ReadError::Io(err)) if err.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(err) => return Err(internal_error("Failed to read modified file", &err)),
    };
    let head_path = old_path.unwrap_or(file);
    let commit = match base {
        Some(commit) => Ok(commit),
        None => svc.rev_parse("HEAD").await,
    };
    let original = match commit {
        Ok(commit) => match submodule_text(svc.submodule_at(&commit, head_path).await) {
            text if text.is_empty() => {
                read_diff_blob(svc, &format!("{commit}:{head_path}"), TEXT_LIMIT).await?
            }
            text => text,
        },
        Err(_) => String::new(),
    };
    Ok((original, modified))
}

/// The line git diffs in place of a submodule's content; empty for a path that
/// is not a submodule.
fn submodule_text(commit: Result<Option<String>, mainframe_git::GitServiceError>) -> String {
    match commit {
        Ok(commit) => commit.map_or_else(String::new, |sha| format!("Subproject commit {sha}")),
        Err(err) => {
            tracing::warn!(error = %err, "submodule lookup failed");
            String::new()
        }
    }
}
