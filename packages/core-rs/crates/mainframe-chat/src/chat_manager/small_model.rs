//! Short texts from the model that names sessions.
use super::{ChatManager, ChatShared};
use crate::handoff::SpanInput;
use crate::handoff::items::map_items;
use crate::handoff::render::render_item;
use crate::handoff::select::select;
use crate::title_generator::resolve_title_binary;
use mainframe_services::settings::read_setting;

impl ChatShared {
    /// Whether Mainframe may write small texts on its own. One setting covers names and the rest.
    pub(crate) async fn small_model_enabled(&self) -> bool {
        let settings = self.deps.settings();
        let disabled = read_setting(settings, "general", "titleGeneration.disabled").await;
        disabled.as_deref() != Some("true")
    }

    /// What the adapter's small model answers to `prompt`, or `None` when it can't.
    pub(crate) async fn write_short(&self, adapter_id: &str, prompt: &str) -> Option<String> {
        let binary = resolve_title_binary(self.deps.settings(), adapter_id).await;
        self.deps.write_short(adapter_id, prompt, &binary).await
    }
}

/// How long a person waits for a text before it counts as not written.
const WRITE_WAIT: std::time::Duration = std::time::Duration::from_secs(60);

/// Who wants a text written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AskedBy {
    /// They pressed a button for it, so the setting doesn't matter.
    Person,
    Mainframe,
}

impl ChatManager {
    /// The session's name and what was said and done in it, in order: at most `budget` bytes, the
    /// first request and the newest parts first. `None` without a word in it.
    pub async fn session_digest(&self, chat_id: &str, budget: u64) -> Option<String> {
        let chat = self.get_chat(chat_id)?;
        let messages = self.get_messages(chat_id).await;
        let span = SpanInput {
            provider: &chat.adapter_id,
            messages: &messages,
            covered: true,
        };
        let tools = self.shared.deps.get_tool_categories(chat_id);
        let subagents = tools.map(|tools| tools.subagent).unwrap_or_default();
        let items = map_items(&[span], chat.todos.as_deref(), &subagents).items;
        let picked = select(&items, budget, |_, _| 0).ok()?.items;
        if picked.is_empty() {
            return None;
        }
        let title = chat.title.as_deref().unwrap_or("Untitled session");
        let said: Vec<String> = picked.iter().map(render_item).collect();
        Some(format!("Session: {title}\n\n{}", said.join("\n\n")))
    }

    /// Whether Mainframe may write for this chat now.
    pub async fn may_write(&self, asked_by: AskedBy) -> bool {
        asked_by == AskedBy::Person || self.shared.small_model_enabled().await
    }

    /// What the chat's small model writes, or `None` when there is no such model or no answer.
    pub async fn write_for_chat(&self, chat_id: &str, prompt: &str) -> Option<String> {
        let chat = self.get_chat(chat_id)?;
        let writing = self.shared.write_short(&chat.adapter_id, prompt);
        tokio::time::timeout(WRITE_WAIT, writing).await.ok()?
    }
}
