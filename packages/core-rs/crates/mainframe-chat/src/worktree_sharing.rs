//! Which open chats run inside a worktree.

use std::collections::HashSet;
use std::path::PathBuf;

use crate::chat_manager::ChatShared;
use mainframe_types::chat::ChatStatus;

impl ChatShared {
    /// A chat runs in its worktree, else in its project's folder. An unreadable chat list counts as in use.
    pub(crate) async fn worktree_used_by_another_chat(&self, chat_id: &str, path: &str) -> bool {
        let chats = match self.deps.chats_list_all() {
            Ok(chats) => chats,
            Err(error) => {
                tracing::warn!(chat_id, %error, "failed to list chats sharing the worktree; keeping it");
                return true;
            }
        };
        let root = resolved(path).await;
        let mut outside: HashSet<String> = HashSet::new();
        for chat in chats {
            if chat.id == chat_id || chat.status == ChatStatus::Archived {
                continue;
            }
            let dir = chat
                .worktree_path
                .or_else(|| self.deps.projects_get_path(&chat.project_id));
            let Some(dir) = dir.filter(|dir| !outside.contains(dir)) else {
                continue;
            };
            if dir == path || resolved(&dir).await.starts_with(&root) {
                return true;
            }
            outside.insert(dir);
        }
        false
    }
}

async fn resolved(path: &str) -> PathBuf {
    tokio::fs::canonicalize(path)
        .await
        .unwrap_or_else(|_| PathBuf::from(path))
}
