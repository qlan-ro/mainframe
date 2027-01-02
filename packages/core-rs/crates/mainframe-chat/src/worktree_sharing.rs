//! Which open chats run inside a worktree.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use crate::chat_manager::ChatShared;
use mainframe_types::chat::{Chat, ChatStatus};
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
    /// A sub-agent's session, or a bot's answer: no list shows it.
    pub helper: bool,
    /// A helper whose task ended and that has nothing left to do.
    /// It needs no folder, so it never keeps a worktree.
    pub finished_helper: bool,
}

impl ChatShared {
    /// A chat runs in its worktree, else in its project's folder. An unreadable chat list counts as in use.
    pub(crate) async fn worktree_used_by_another_chat(&self, chat_id: &str, path: &str) -> bool {
        self.worktree_used_beyond(&[chat_id], path).await
    }

    /// Whether a chat other than `chat_ids` uses the worktree.
    pub(crate) async fn worktree_used_beyond(&self, chat_ids: &[&str], path: &str) -> bool {
        match self.worktree_users(path).await {
            Ok(users) => users
                .iter()
                .any(|user| !chat_ids.contains(&user.chat_id.as_str()) && !user.finished_helper),
            Err(error) => {
                tracing::warn!(?chat_ids, %error, "failed to list chats sharing the worktree; keeping it");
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
                .clone()
                .or_else(|| chat.bound_project_path.clone())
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
                    helper: is_helper(&chat),
                    finished_helper: self.is_finished_helper(&chat)?,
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

    fn is_finished_helper(&self, chat: &Chat) -> Result<bool, SeamError> {
        let ended = match &chat.orchestration.delegation {
            Some(task) => chat.is_delegated() && task.status.is_terminal(),
            None => chat.orchestration.asked_by_chat_id.is_some(),
        };
        Ok(ended && self.open_work(chat)?.is_none())
    }

    /// The finished helpers below `chat_id`, deepest first. Nothing below a helper that still works counts.
    pub(crate) fn finished_helpers(&self, chat_id: &str) -> Result<Vec<String>, SeamError> {
        let chats = self.deps.chats_list_all()?;
        let mut found: Vec<String> = Vec::new();
        let mut parents = vec![chat_id.to_owned()];
        while let Some(parent) = parents.pop() {
            for chat in &chats {
                let below = chat.parent_chat_id.as_ref().and_then(Option::as_ref) == Some(&parent);
                if below
                    && chat.status != ChatStatus::Archived
                    && !found.contains(&chat.id)
                    && self.is_finished_helper(chat)?
                {
                    found.push(chat.id.clone());
                    parents.push(chat.id.clone());
                }
            }
        }
        found.reverse();
        Ok(found)
    }

    /// Every session whose worktree is `path`, archived ones too.
    pub(crate) async fn chats_of_worktree(&self, path: &str) -> Result<Vec<Chat>, SeamError> {
        let root = resolved(path).await;
        let mut found = Vec::new();
        for chat in self.deps.chats_list_all()? {
            if let Some(worktree) = &chat.worktree_path
                && (worktree == path || resolved(worktree).await == root)
            {
                found.push(chat);
            }
        }
        Ok(found)
    }

    /// The sessions above `chats` that asked for them, directly or through another, archived ones too.
    pub(crate) fn askers_of(&self, chats: &[Chat]) -> Result<Vec<Chat>, SeamError> {
        let all = self.deps.chats_list_all()?;
        let mut known: HashSet<String> = chats.iter().map(|chat| chat.id.clone()).collect();
        let (mut waiting, mut found) = (chats.to_vec(), Vec::new());
        while let Some(chat) = waiting.pop() {
            let parent = chat.parent_chat_id.flatten();
            for id in [parent, chat.orchestration.created_by_chat_id]
                .into_iter()
                .flatten()
            {
                if known.insert(id.clone())
                    && let Some(asker) = all.iter().find(|chat| chat.id == id)
                {
                    waiting.push(asker.clone());
                    found.push(asker.clone());
                }
            }
        }
        Ok(found)
    }
}

fn is_helper(chat: &Chat) -> bool {
    chat.is_delegated() || chat.orchestration.asked_by_chat_id.is_some()
}

async fn resolved(path: &str) -> PathBuf {
    tokio::fs::canonicalize(path)
        .await
        .unwrap_or_else(|_| PathBuf::from(path))
}
