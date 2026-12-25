//! Narrow ChatManager seam for the agent port — fakeable in unit tests without
//! a full `ChatManagerDeps` graph.

use std::sync::Arc;

use mainframe_acp::commands::{CommandSources, CommandTarget, effective_catalog, resolve};
use mainframe_acp::prompt::SlashInvocation;
use mainframe_adapter_api::{AdapterError, AdapterRegistry};
use mainframe_chat::chat_manager::{ChatManager, SendError};
use mainframe_chat::config_manager::ConfigError;
use mainframe_chat::lifecycle_manager::LifecycleError;
use mainframe_orchestration::last_assistant_text;
use mainframe_types::BoxFuture;
use mainframe_types::chat::{Chat, NewChat};
use mainframe_types::settings::ExecutionMode;
use mainframe_types::skill::SkillInvocation;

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
    ) -> BoxFuture<'a, Result<String, LifecycleError>>;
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
    adapters: Arc<AdapterRegistry>,
}

impl ChatManagerPort {
    pub fn new(chats: Arc<ChatManager>, adapters: Arc<AdapterRegistry>) -> Self {
        Self { chats, adapters }
    }

    /// A provider without Auto may run it with fewer questions, so the chat asks instead.
    async fn leave_unsupported_auto(&self, chat: &Chat) -> Result<(), LifecycleError> {
        let adapter = self.adapters.get(&chat.adapter_id);
        if chat.permission_mode != Some(ExecutionMode::Auto)
            || adapter.is_some_and(|adapter| adapter.capabilities().auto_mode)
        {
            return Ok(());
        }
        self.chats
            .update_chat_config(&chat.id, None, None, Some(ExecutionMode::Default), None)
            .await
            .map_err(|error| AdapterError::Message(error.to_string()).into())
    }

    /// The skill a leading `/name` picks, for a runtime that does not read it from the text.
    async fn picked_skill(&self, chat_id: &str, content: &str) -> Option<SkillInvocation> {
        let slash = SlashInvocation::of_text(content).filter(|slash| !slash.name.contains('/'))?;
        let chat = self.chats.get_chat(chat_id)?;
        let provider = self
            .adapters
            .get(&chat.adapter_id)
            .and_then(|adapter| adapter.skills())
            .filter(|skills| skills.structured_invocation())?;
        let cwd = self.chats.get_effective_path(chat_id)?;
        let skills = provider
            .list_skills(cwd)
            .await
            .inspect_err(|error| tracing::warn!(chat_id, %error, "failed to list skills for an automation prompt"))
            .ok()?;
        let catalog = effective_catalog(&CommandSources {
            adapter_id: &chat.adapter_id,
            builtins: &[],
            provider: None,
            skills: &skills,
            structured_skills: true,
        });
        match resolve(&catalog, &slash.name).map(|entry| &entry.target) {
            Some(CommandTarget::Skill(skill)) => Some(skill.clone()),
            _ => None,
        }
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
    ) -> BoxFuture<'a, Result<String, LifecycleError>> {
        Box::pin(async move {
            let chat = self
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
                        scratch_path: None,
                        bound_project_path: None,
                        input_folders: Vec::new(),
                    },
                    None,
                    branch_name,
                )
                .await?;
            self.leave_unsupported_auto(&chat).await?;
            Ok(chat.id)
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
        Box::pin(async move {
            match self.picked_skill(chat_id, content).await {
                Some(skill) => self.chats.send_skill_message(chat_id, content, skill).await,
                None => self.chats.send_message(chat_id, content, None, None).await,
            }
        })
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
