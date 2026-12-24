//! Which open chats run inside a worktree.

use std::collections::HashMap;
use std::path::PathBuf;

use crate::chat_manager::ChatShared;
use mainframe_types::chat::ChatStatus;
use mainframe_types::seam_error::SeamError;

/// An open chat whose working directory is the worktree or inside it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorktreeUser {
    pub chat_id: String,
    pub project_id: String,
    /// The directory the chat runs in, as stored: its worktree, else its project's folder.
    pub dir: String,
    /// `dir` resolved, which is the spool prefix of its background tasks.
    pub resolved_dir: String,
}

impl ChatShared {
    /// A chat runs in its worktree, else in its project's folder. An unreadable chat list counts as in use.
    pub(crate) async fn worktree_used_by_another_chat(&self, chat_id: &str, path: &str) -> bool {
        match self.worktree_users(path).await {
            Ok(users) => users.iter().any(|user| user.chat_id != chat_id),
            Err(error) => {
                tracing::warn!(chat_id, %error, "failed to list chats sharing the worktree; keeping it");
                true
            }
        }
    }

    /// Every open chat, in any project, that runs in `path` or a directory inside it, by chat id.
    pub(crate) async fn worktree_users(&self, path: &str) -> Result<Vec<WorktreeUser>, SeamError> {
        let chats = self.deps.chats_list_all()?;
        let root = resolved(path).await;
        let mut resolved_dirs: HashMap<String, PathBuf> = HashMap::new();
        let mut users = Vec::new();
        for chat in chats {
            if chat.status == ChatStatus::Archived || chat.is_replaced() {
                continue;
            }
            let dir = chat
                .worktree_path
                .or(chat.bound_project_path)
                .or_else(|| self.deps.projects_get_path(&chat.project_id));
            let Some(dir) = dir else {
                continue;
            };
            let real = match resolved_dirs.get(&dir) {
                Some(real) => real.clone(),
                None => {
                    let real = resolved(&dir).await;
                    resolved_dirs.insert(dir.clone(), real.clone());
                    real
                }
            };
            if dir == path || real.starts_with(&root) {
                users.push(WorktreeUser {
                    chat_id: chat.id,
                    project_id: chat.project_id,
                    resolved_dir: real.to_string_lossy().into_owned(),
                    dir,
                });
            }
        }
        users.sort_by(|a, b| a.chat_id.cmp(&b.chat_id));
        Ok(users)
    }
}

async fn resolved(path: &str) -> PathBuf {
    tokio::fs::canonicalize(path)
        .await
        .unwrap_or_else(|_| PathBuf::from(path))
}
