use super::*;
use mainframe_types::seam_error::SeamError;

impl ChatLifecycleManager {
    /// Whether archiving `chat` would stop an app or a tunnel: it is the last
    /// session in its folder and one of them runs there.
    pub(crate) fn archive_stops_services(&self, chat: &Chat) -> Result<bool, SeamError> {
        let deps = &self.shared.deps;
        let Some(project_path) = deps.chat_project_path(chat) else {
            return Ok(false);
        };
        let path = chat.worktree_path.as_ref().unwrap_or(&project_path);
        if !deps.serves(&chat.project_id, path, &chat.id) {
            return Ok(false);
        }
        let chats = deps.chats_list(&chat.project_id)?;
        Ok(
            is_last_active_chat_for_scope(&chats, &project_path, path, &chat.id)
                && !self.unsent_session_uses(chat, &chats, &project_path, path),
        )
    }
}
