use super::*;
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::seam_error::SeamError;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Keeps the project's private forks for a person who lost access to it. Running turns go on,
    /// and a repeated call moves nothing more.
    pub async fn release_private_forks(&self, project_id: &str) -> Result<Vec<String>, SeamError> {
        let _folders = self.lock_project_folders(project_id).await;
        let released = self.shared.deps.release_private_forks(project_id)?;
        for chat_id in &released {
            let stored = self.shared.deps.chats_get(chat_id)?;
            if let (Some(cell), Some(stored)) = (self.get_active(chat_id), stored) {
                let chat = &mut cell.lock_recover().chat;
                chat.project_id = NO_PROJECT_ID.to_owned();
                chat.no_project = true;
                chat.bound_project_path = stored.bound_project_path;
            }
            if let Some(chat) = self.get_chat(chat_id) {
                self.shared
                    .emit(DaemonEvent::ChatUpdated { chat, reason: None });
            }
        }
        info!(project_id, count = released.len(), "private forks released");
        Ok(released)
    }
}
