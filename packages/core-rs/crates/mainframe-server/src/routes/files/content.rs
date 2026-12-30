//! One file's text or bytes: from where the chat works, or from what stayed of its deleted worktree.
use super::external::{Source, read_file};
use super::*;
use crate::routes::kept_file::kept_file;

pub(super) async fn file_content(
    State(ctx): State<Arc<AppCtx>>,
    AxPath(id): AxPath<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let kept = match qget(&q, "path") {
        Some(path) => kept_file(&ctx, &id, qget(&q, "chatId"), path).await,
        None => None,
    };
    let from_worktree = kept.is_some();
    let (base, kept_path) = match kept {
        Some((scope, path)) => (scope.path, Some(path)),
        None => match resolve_query_scope(&ctx, &id, &q).await {
            Ok(scope) => (scope.path, None),
            Err(resp) => return resp.into_response(),
        },
    };
    let path = kept_path.as_deref().or_else(|| qget(&q, "path"));
    let Some(file_path) = path.filter(|p| !p.is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "path query required");
    };
    let is_base64 = qget(&q, "encoding") == Some("base64");

    match resolve_readable_path(&base, file_path).await {
        Some((full, contained)) => {
            if let Err(err) = ctx.core.own_files.check(&full).await {
                return err.into_response();
            }
            let source = match from_worktree {
                true => Source::Kept,
                false => Source::Project { contained },
            };
            read_file(&full, file_path, is_base64, source).await
        }
        None if missing_project_file(&base, file_path).await.is_some() => {
            fail(StatusCode::NOT_FOUND, "File not found")
        }
        None => fail(StatusCode::FORBIDDEN, "Path outside project"),
    }
}
