//! The credential and the guidance each spawned session gets.

use mainframe_types::orchestration::OrchestrationMcpLaunch;

use super::OrchestrationService;
use crate::system_prompt::GOAL_PROMPT;

impl OrchestrationService {
    /// The credential for one spawn of `chat_id` (revoking any earlier one).
    pub async fn issue_launch(&self, chat_id: &str, session_id: &str) -> OrchestrationMcpLaunch {
        // Unread, it could be one, and the CLI's own tools can't be taken back later.
        let only_these_tools = self.works_on_goal(chat_id, true).await;
        let system_prompt = if only_these_tools {
            GOAL_PROMPT.to_owned()
        } else {
            crate::system_prompt(self.catalogue_bot(chat_id).await)
        };
        self.release(chat_id);
        OrchestrationMcpLaunch {
            url: self.endpoint_url.clone(),
            token: self.credentials.issue(chat_id, session_id),
            system_prompt,
            only_these_tools,
        }
    }

    pub fn revoke(&self, chat_id: &str) {
        self.credentials.revoke_chat(chat_id);
    }

    /// The process of `session_id` ended.
    pub fn revoke_session(&self, session_id: &str) {
        self.credentials.revoke_by_session_id(session_id);
    }
}
