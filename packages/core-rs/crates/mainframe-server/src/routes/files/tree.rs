use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use axum::extract::{Path as AxPath, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use mainframe_runtime::fs::resolve_and_validate_path;

use super::{FsEntry, entry_dir_or_file, qget, sort_entries};
use crate::ctx::AppCtx;
use crate::respond::{fail, ok};
use crate::routes::git_scope::resolve_query_scope;

const TREE_HIDDEN: &[&str] = &[".git"];

pub(super) async fn tree(
    State(ctx): State<Arc<AppCtx>>,
    AxPath(id): AxPath<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let base = match resolve_query_scope(&ctx, &id, &q).await {
        Ok(scope) => scope.path,
        Err(resp) => return resp.into_response(),
    };
    let dir_path = qget(&q, "path").filter(|p| !p.is_empty()).unwrap_or(".");

    let Some(full) = resolve_and_validate_path(&base, dir_path).await else {
        return fail(StatusCode::FORBIDDEN, "Path outside project");
    };
    match read_dir_entries(&full, &base).await {
        Some(entries) => ok(entries),
        None => fail(StatusCode::NOT_FOUND, "Directory not found"),
    }
}

async fn read_dir_entries(full: &str, base: &str) -> Option<Vec<FsEntry>> {
    // The resolved directory uses the physical path even if the project root is a symlink.
    let root = tokio::fs::canonicalize(base).await.ok()?;
    let directory = Path::new(full).strip_prefix(root).ok()?;
    let mut read_dir = tokio::fs::read_dir(full).await.ok()?;
    let mut entries: Vec<FsEntry> = Vec::new();
    while let Ok(Some(entry)) = read_dir.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        if TREE_HIDDEN.contains(&name.as_str()) {
            continue;
        }
        let entry_path = Path::new(full).join(&name);
        let Some(entry_type) = entry_dir_or_file(&entry, &entry_path).await else {
            continue; // broken symlink / race
        };
        entries.push(FsEntry {
            path: directory.join(&name).to_string_lossy().into_owned(),
            name,
            entry_type,
        });
    }
    sort_entries(&mut entries);
    Some(entries)
}
