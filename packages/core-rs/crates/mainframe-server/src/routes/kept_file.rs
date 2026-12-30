//! A file a chat links to whose worktree was deleted: where its copy is.

use std::path::Path;

use mainframe_runtime::fs::resolve_and_validate_path;
use mainframe_services::workspace::kept_copies;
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
    let copies = match path.strip_prefix(&kept) {
        Ok(copy) => vec![copy.to_path_buf()],
        Err(_) => match kept_copies(&kept, path).await {
            copies if copies.is_empty() || still_there(ctx, &chat, path).await? => return None,
            copies => copies,
        },
    };
    let kept = kept.to_str()?.to_owned();
    for copy in copies {
        let copy = copy.to_str()?;
        if resolve_and_validate_path(&kept, copy).await.is_some() {
            let scope = ResolvedGitScope {
                path: kept.clone(),
                root: kept,
            };
            return Some((scope, copy.to_owned()));
        }
    }
    None
}

/// Whether the link still leads to a file. The chat may have moved on to another worktree or the
/// project's own folder since. A file that can't be looked at counts as there.
async fn still_there(ctx: &AppCtx, chat: &Chat, link: &Path) -> Option<bool> {
    let here = match &chat.worktree_path {
        _ if link.is_absolute() => String::new(),
        Some(worktree) => worktree.clone(),
        None => ctx.effective_path(&chat.project_id, Some(&chat.id)).await?,
    };
    let at = Path::new(&here).join(link);
    Some(tokio::fs::try_exists(at).await.unwrap_or(true))
}
