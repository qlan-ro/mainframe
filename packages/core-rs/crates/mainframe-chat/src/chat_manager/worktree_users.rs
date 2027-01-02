//! The open chats that run in a worktree, and stopping their work before it is deleted.
use super::*;

impl ChatManager {
    /// Every open chat, in any project, that runs in the worktree or a directory inside it.
    pub async fn worktree_users(
        &self,
        worktree_path: &str,
    ) -> Result<Vec<crate::WorktreeUser>, mainframe_types::seam_error::SeamError> {
        self.shared.worktree_users(worktree_path).await
    }

    /// Every session whose worktree this is, archived ones too.
    pub async fn chats_of_worktree(
        &self,
        worktree_path: &str,
    ) -> Result<Vec<Chat>, mainframe_types::seam_error::SeamError> {
        self.shared.chats_of_worktree(worktree_path).await
    }

    /// Whether one of them still has something to do: a turn, a queued message, a background task.
    pub fn anyone_works(
        &self,
        users: &[crate::WorktreeUser],
    ) -> Result<bool, mainframe_types::seam_error::SeamError> {
        for user in users {
            let chat = self.try_get_chat(&user.chat_id)?;
            if let Some(chat) = chat
                && (self.shared.open_work(&chat)?.is_some()
                    || !self.shared.deps.tracker_list_live(&chat.id).is_empty())
            {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// The finished sub-agents an archive of this chat takes along.
    pub fn finished_helpers(
        &self,
        chat_id: &str,
    ) -> Result<Vec<String>, mainframe_types::seam_error::SeamError> {
        self.shared.finished_helpers(chat_id)
    }

    /// Stops the launch processes and tunnels each user runs in its own directory.
    pub async fn stop_services_of(&self, users: &[crate::WorktreeUser]) {
        for user in users {
            if let Some(stop) = self
                .shared
                .deps
                .stop_launch_processes(&user.project_id, &user.dir)
            {
                stop.await;
            }
            if let Some(stop) = self
                .shared
                .deps
                .stop_scope_tunnels(&user.project_id, &user.dir)
            {
                stop.await;
            }
        }
    }

    /// Stops each user's running session without ending its chat. Returns the
    /// users whose session would not stop, which keep running.
    pub async fn stop_sessions_of<'a>(&self, users: &'a [crate::WorktreeUser]) -> Vec<&'a str> {
        let mut running = Vec::new();
        for user in users {
            if let Err(error) = self.lifecycle.try_stop_chat(&user.chat_id).await {
                tracing::warn!(%error, chat_id = %user.chat_id, "session would not stop; keeping its worktree");
                running.push(user.chat_id.as_str());
            }
        }
        running
    }

    /// The users whose session process may still be alive, including one closing toward an unconfirmed exit.
    pub fn live_sessions_of<'a>(&self, users: &'a [crate::WorktreeUser]) -> Vec<&'a str> {
        users
            .iter()
            .filter(|user| {
                self.get_session_for_chat(&user.chat_id)
                    .is_some_and(|session| session.is_spawned() || session.is_closing())
            })
            .map(|user| user.chat_id.as_str())
            .collect()
    }
}
