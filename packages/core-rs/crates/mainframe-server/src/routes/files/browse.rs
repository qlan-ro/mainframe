use std::collections::HashMap;
use std::path::{Path, PathBuf};

use axum::extract::Query;
use axum::http::StatusCode;
use axum::response::Response;

use super::entries::{FsEntry, entry_dir_or_file, sort_entries};
use super::qget;
use crate::fs_utils::{is_ignored_dir, path_resolve};
use crate::respond::{fail, ok};

fn browse_path(home: &str, cwd: &str, path: Option<&str>, include_files: bool) -> PathBuf {
    let path = path.filter(|p| !p.is_empty()).unwrap_or(home);
    let requested = match path.strip_prefix('~') {
        Some(rest) => format!("{home}{rest}"),
        None => path.to_owned(),
    };
    if include_files {
        // HTML authorization needs the selected aliases, including any symlink before "..".
        Path::new(cwd).join(requested)
    } else {
        path_resolve(cwd, &requested).into()
    }
}

pub(super) async fn browse_filesystem(Query(q): Query<HashMap<String, String>>) -> Response {
    let include_files = match parse_booleanish(qget(&q, "includeFiles")) {
        Ok(v) => v,
        Err(()) => return fail(StatusCode::BAD_REQUEST, "Invalid input"),
    };
    let include_hidden = match parse_booleanish(qget(&q, "includeHidden")) {
        Ok(v) => v,
        Err(()) => return fail(StatusCode::BAD_REQUEST, "Invalid input"),
    };
    let Some(home) = dirs::home_dir() else {
        return fail(StatusCode::NOT_FOUND, "Directory not found");
    };
    let cwd = std::env::current_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| "/".to_string());
    let requested = browse_path(
        &home.to_string_lossy(),
        &cwd,
        qget(&q, "path"),
        include_files,
    );
    let Ok(real) = tokio::fs::canonicalize(&requested).await else {
        return fail(StatusCode::NOT_FOUND, "Directory not found");
    };
    let entry_base = if include_files { &requested } else { &real };

    match browse_entries(&real, entry_base, include_files, include_hidden).await {
        Some(entries) => {
            ok(serde_json::json!({ "path": real.to_string_lossy(), "entries": entries }))
        }
        None => fail(StatusCode::NOT_FOUND, "Directory not found"),
    }
}

async fn browse_entries(
    real: &Path,
    entry_base: &Path,
    include_files: bool,
    include_hidden: bool,
) -> Option<Vec<FsEntry>> {
    let mut read_dir = tokio::fs::read_dir(real).await.ok()?;
    let mut entries: Vec<FsEntry> = Vec::new();
    while let Ok(Some(entry)) = read_dir.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Ok(ft) = entry.file_type().await else {
            continue;
        };
        if !ft.is_dir() && !ft.is_file() && !ft.is_symlink() {
            continue;
        }
        if !include_hidden && name.starts_with('.') {
            continue;
        }
        if is_ignored_dir(&name) {
            continue;
        }
        if !include_files && !ft.is_dir() && !ft.is_symlink() {
            continue;
        }
        let Some(entry_type) = entry_dir_or_file(&entry, &entry.path()).await else {
            continue;
        };
        if !include_files && entry_type == "file" {
            continue;
        }
        entries.push(FsEntry {
            path: entry_base.join(&name).to_string_lossy().into_owned(),
            name,
            entry_type,
        });
    }
    sort_entries(&mut entries);
    Some(entries)
}

fn parse_booleanish(raw: Option<&str>) -> Result<bool, ()> {
    match raw {
        None => Ok(false),
        Some("true") => Ok(true),
        Some("false") => Ok(false),
        Some(_) => Err(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_browse_expands_home_and_relative_paths_without_erasing_aliases() {
        for (input, expected) in [
            (None, "/home/user"),
            (Some("~"), "/home/user"),
            (Some(r"~/daily\reports/.."), r"/home/user/daily\reports/.."),
            (Some("link/../docs"), "/workspace/link/../docs"),
            (Some("/"), "/"),
        ] {
            assert_eq!(
                browse_path("/home/user", "/workspace", input, true),
                Path::new(expected)
            );
        }
    }
}
