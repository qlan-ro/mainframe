//! `GET /api/filesystem/recent-folders`: where sessions ran lately, in this
//! app or in a provider's own. The paths may name work outside every project,
//! so only the computer they are on may ask.

use std::collections::HashSet;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::extract::{ConnectInfo, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum::routing::get;
use mainframe_adapter_api::MAX_RECENT_FOLDERS;
use mainframe_types::recent_folder::RecentFolder;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::net::is_loopback_request;
use crate::respond::{ApiError, ok};

const MAX_FOLDERS: usize = 30;

async fn recent_folders(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    if !is_loopback_request(peer, &headers) {
        let text = "Recent folders are only shown on the computer they are on.";
        return Err(ApiError::new(StatusCode::FORBIDDEN, text));
    }
    let chats = |db: &mainframe_db::DatabaseManager| db.chats.recent_folders(MAX_RECENT_FOLDERS);
    let mut found = ctx.core.db.call(chats).await?;
    for adapter in ctx.core.adapter_registry.get_all() {
        if let Some(sessions) = adapter.external_sessions() {
            found.extend(sessions.recent_folders().await);
        }
    }
    let own = ctx.core.data_dir.clone();
    let folders = tokio::task::spawn_blocking(move || existing(found, &own))
        .await
        .map_err(|error| ApiError::internal("listing recent folders", error))?;
    Ok(ok(json!({ "folders": folders })))
}

/// The folders that still exist, newest first and each once. The app's `own`
/// folder holds only sessions without a folder of their own.
fn existing(mut found: Vec<RecentFolder>, own: &Path) -> Vec<RecentFolder> {
    found.sort_by(|a, b| b.last_used_at.cmp(&a.last_used_at));
    let own = own.canonicalize().unwrap_or_else(|_| own.to_owned());
    let mut seen = HashSet::new();
    let folders = found.into_iter().filter_map(|folder| {
        let path = PathBuf::from(&folder.path);
        let path = main_checkout(&path).unwrap_or(path);
        let real = path.canonicalize().ok().filter(|real| real.is_dir())?;
        let offered = path.is_absolute() && !real.starts_with(&own) && seen.insert(real);
        let path = path.to_str()?.to_owned();
        offered.then_some(RecentFolder { path, ..folder })
    });
    folders.take(MAX_FOLDERS).collect()
}

/// The repository a linked worktree belongs to: `.git` there is a file that
/// names `<repository>/.git/worktrees/<name>`, from the worktree when relative.
fn main_checkout(folder: &Path) -> Option<PathBuf> {
    let link = std::fs::read_to_string(folder.join(".git")).ok()?;
    let link = Path::new(link.strip_prefix("gitdir:")?.trim());
    let admin = if link.is_relative() {
        folder.join(link).canonicalize().ok()?
    } else {
        link.to_owned()
    };
    let worktrees = admin
        .parent()
        .filter(|dir| dir.ends_with(".git/worktrees"))?;
    Some(worktrees.parent()?.parent()?.to_owned())
}

pub(crate) fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/filesystem/recent-folders", get(recent_folders))
}

#[cfg(test)]
#[path = "recent_folders_tests.rs"]
mod tests;
