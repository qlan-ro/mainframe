//! Narrow ChatManager seam for the agent port — fakeable in unit tests without
//! a full `ChatManagerDeps` graph.

use std::sync::Arc;

use mainframe_chat::chat_manager::{ChatManager, SendError};
use mainframe_chat::config_manager::ConfigError;
use mainframe_orchestration::last_assistant_text;
use mainframe_types::BoxFuture;
use mainframe_types::chat::NewChat;

pub trait AgentChatPort: Send + Sync {
    /// `create_chat_with_defaults` → the new chat id. `branch_name` rides the
    /// create so the chat row carries it from birth.
    /// `automation_run_id` stamps the chat as automation-created so the
    /// sessions sidebar hides it from the default list.
    fn create_chat<'a>(
        &'a self,
        project_id: &'a str,
        adapter_id: &'a str,
        model: Option<&'a str>,
        permission_mode: Option<&'a str>,
        branch_name: Option<&'a str>,
        automation_run_id: &'a str,
    ) -> BoxFuture<'a, Result<String, mainframe_chat::lifecycle_manager::LifecycleError>>;
    /// Put the chat in a worktree on `branch_name`, reusing the branch (and the
    /// worktree that has it checked out) when an earlier run created it.
    fn enable_or_reuse_worktree<'a>(
        &'a self,
        chat_id: &'a str,
        base_branch: &'a str,
        branch_name: &'a str,
    ) -> BoxFuture<'a, Result<(), ConfigError>>;
    fn send_message<'a>(
        &'a self,
        chat_id: &'a str,
        content: &'a str,
    ) -> BoxFuture<'a, Result<(), SendError>>;
    /// The last assistant text block — the step's `result` output and the A2
    /// parse input (without the push notification length cap).
    fn last_assistant_text<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, String>;
    /// Best-effort session stop (run-cancel sweep).
    fn interrupt<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, ()>;
    /// A turn is running or a prompt is queued, so a terminal frame is still to come.
    fn is_busy(&self, chat_id: &str) -> bool;
}

pub struct ChatManagerPort {
    chats: Arc<ChatManager>,
}

impl ChatManagerPort {
    pub fn new(chats: Arc<ChatManager>) -> Self {
        Self { chats }
    }
}

impl AgentChatPort for ChatManagerPort {
    fn create_chat<'a>(
        &'a self,
        project_id: &'a str,
        adapter_id: &'a str,
        model: Option<&'a str>,
        permission_mode: Option<&'a str>,
        branch_name: Option<&'a str>,
        automation_run_id: &'a str,
    ) -> BoxFuture<'a, Result<String, mainframe_chat::lifecycle_manager::LifecycleError>> {
        Box::pin(async move {
            Ok(self
                .chats
                .create_chat_with_defaults(
                    NewChat {
                        project_id: project_id.to_string(),
                        adapter_id: adapter_id.to_string(),
                        model: model.map(str::to_string),
                        permission_mode: permission_mode.map(str::to_string),
                        automation_run_id: Some(automation_run_id.to_string()),
                        // An existing caller passing temporary=false:
                        // automation-created chats are already hidden from the
                        // default listing by `automation_run_id`.
                        temporary: false,
                        scratch_root: None,
                        bound_project_path: None,
                        input_folders: Vec::new(),
                    },
                    None,
                    branch_name,
                )
                .await?
                .id)
        })
    }

    fn enable_or_reuse_worktree<'a>(
        &'a self,
        chat_id: &'a str,
        base_branch: &'a str,
        branch_name: &'a str,
    ) -> BoxFuture<'a, Result<(), ConfigError>> {
        Box::pin(async move {
            self.chats
                .enable_or_reuse_worktree(chat_id, base_branch, branch_name)
                .await
        })
    }

    fn send_message<'a>(
        &'a self,
        chat_id: &'a str,
        content: &'a str,
    ) -> BoxFuture<'a, Result<(), SendError>> {
        Box::pin(async move { self.chats.send_message(chat_id, content, None, None).await })
    }

    fn last_assistant_text<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, String> {
        Box::pin(async move { last_assistant_text(&self.chats.get_messages(chat_id).await) })
    }

    fn interrupt<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            let _ = self.chats.interrupt_chat(chat_id).await; /* expected */
        })
    }

    fn is_busy(&self, chat_id: &str) -> bool {
        // On a result the cell turns idle before the terminal frame and the stamp clears after.
        self.chats.is_chat_working(chat_id)
            || self.chats.turn_started_at_ms(chat_id).is_some()
            || self.chats.queued_message_count(chat_id) > 0
    }
}
