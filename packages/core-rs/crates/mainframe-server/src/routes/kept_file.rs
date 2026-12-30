//! A file a chat links to whose worktree was deleted: where its copy is.

use std::path::{Path, PathBuf};

use mainframe_services::workspace::{noted_worktree, passed_on_from};
use mainframe_types::chat::Chat;

use super::git_scope::ResolvedGitScope;
use crate::ctx::AppCtx;

/// The folder the copy is in now, and its path there. `None` when the file is still where the link says.
pub(crate) async fn kept_file(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
    path: &str,
) -> Option<(ResolvedGitScope, String)> {
    let id = chat_id?.to_owned();
    let chat = ctx.core.db.call(move |db| db.chats.get(&id)).await.ok()??;
    if chat.project_id != project_id {
        return None;
    }
    let kept = crate::own_files::kept_files_dir(&ctx.core.data_dir, &chat.id);
    let path = Path::new(path);
    let inside = match path.strip_prefix(&kept) {
        Ok(copy) => copy.to_path_buf(),
        Err(_) => match own_copy(ctx, &chat, &kept, path).await {
            Some(inside) => inside,
            None => passed_on(&kept, path).await?,
        },
    };
    let (kept, inside) = (kept.to_str()?.to_owned(), inside.to_str()?.to_owned());
    mainframe_runtime::fs::resolve_and_validate_path(&kept, &inside).await?;
    let scope = ResolvedGitScope {
        path: kept.clone(),
        root: kept,
    };
    Some((scope, inside))
}

/// From the worktree the chat worked in. It may have moved on to the project's own folder since.
async fn own_copy(ctx: &AppCtx, chat: &Chat, kept: &Path, path: &Path) -> Option<PathBuf> {
    let noted = noted_worktree(kept).await;
    let here = match &chat.worktree_path {
        Some(worktree) => worktree.clone(),
        None if noted.is_some() => ctx.effective_path(&chat.project_id, Some(&chat.id)).await?,
        None => return None,
    };
    // An absolute path replaces `here`.
    if exists(&Path::new(&here).join(path)).await {
        return None;
    }
    if path.is_relative() {
        return Some(path.to_path_buf());
    }
    let worktrees = [chat.worktree_path.as_deref(), noted.as_deref()];
    let mut inside = worktrees
        .into_iter()
        .flatten()
        .filter_map(|root| path.strip_prefix(root).ok());
    inside.next().map(Path::to_path_buf)
}

/// From the worktree of another session, whose link the chat passed on.
async fn passed_on(kept: &Path, link: &Path) -> Option<PathBuf> {
    if link.is_relative() || exists(link).await {
        return None;
    }
    let copy = passed_on_from(kept, link);
    copy.strip_prefix(kept).ok().map(Path::to_path_buf)
}

/// A file that can't be looked at counts as there.
async fn exists(path: &Path) -> bool {
    tokio::fs::try_exists(path).await.unwrap_or(true)
}
