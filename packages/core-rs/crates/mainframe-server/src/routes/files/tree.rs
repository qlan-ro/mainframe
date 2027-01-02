use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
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
    match read_dir_entries(&full, &base, dir_path).await {
        Some(entries) => ok(entries),
        None => fail(StatusCode::NOT_FOUND, "Directory not found"),
    }
}

async fn tree_path(full: &str, base: &str, requested: &str) -> Option<(PathBuf, HashSet<PathBuf>)> {
    let root = tokio::fs::canonicalize(base).await.ok()?;
    let physical = Path::new(full).strip_prefix(&root).ok()?;
    let requested = Path::new(requested);
    let directory = if requested
        .components()
        .all(|part| matches!(part, Component::Normal(_) | Component::CurDir))
    {
        requested.strip_prefix(".").unwrap_or(requested)
    } else {
        physical
    };

    // A package can link to a sibling whose own link returns to a logical ancestor.
    let mut ancestors = HashSet::new();
    for parent in directory.ancestors() {
        ancestors.insert(tokio::fs::canonicalize(root.join(parent)).await.ok()?);
    }
    Some((directory.to_owned(), ancestors))
}

async fn read_dir_entries(full: &str, base: &str, requested: &str) -> Option<Vec<FsEntry>> {
    let (directory, ancestors) = tree_path(full, base, requested).await?;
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
        if entry_type == "directory" {
            let Ok(kind) = entry.file_type().await else {
                continue;
            };
            let target = if kind.is_symlink() {
                let Ok(target) = tokio::fs::canonicalize(&entry_path).await else {
                    continue;
                };
                target
            } else {
                entry_path
            };
            if ancestors.contains(&target) {
                continue;
            }
        }
        entries.push(FsEntry {
            path: directory.join(&name).to_string_lossy().into_owned(),
            name,
            entry_type,
        });
    }
    sort_entries(&mut entries);
    Some(entries)
}
