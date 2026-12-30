//! `GET /api/projects/{id}/search/files`.

use super::*;

/// The files whose name or path has `q`, best first. `path` keeps to one folder, and
/// `viewable=true` adds pictures and PDFs.
pub(super) async fn search_files(
    State(ctx): State<Arc<AppCtx>>,
    AxPath(id): AxPath<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let base = match resolve_query_scope(&ctx, &id, &q).await {
        Ok(scope) => scope.path,
        Err(resp) => return resp.into_response(),
    };
    let query = qget(&q, "q").unwrap_or("").to_lowercase();
    if query.is_empty() {
        return ok(Vec::<FileHit>::new());
    }
    if tokio::fs::canonicalize(&base).await.is_err() {
        return crate::respond::ApiError::project_not_found().into_response();
    }
    let limit = parse_limit(qget(&q, "limit"), 50, 200);
    let folder = qget(&q, "path").filter(|path| !matches!(*path, "" | "."));
    let viewable = qget(&q, "viewable") == Some("true");
    let mut ranked_hits: [Vec<FileHit>; RANKS] = std::array::from_fn(|_| Vec::new());

    let files = list_files_with_ripgrep(
        &base,
        &ListFilesOptions {
            use_builtin_ignore_only: true,
            ..Default::default()
        },
    )
    .await;
    for rel in files.iter() {
        if folder.is_some_and(|folder| !Path::new(rel).starts_with(folder)) {
            continue;
        }
        if let Some((rank, hit)) = file_hit(rel, &query, viewable)
            && ranked_hits[rank].len() < limit
        {
            ranked_hits[rank].push(hit);
        }
    }

    ok(ranked_hits
        .into_iter()
        .flatten()
        .take(limit)
        .collect::<Vec<_>>())
}
