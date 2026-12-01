//! Reload-path rendering for a sub-agent card, keyed on the child thread id
//! (`history_convert.rs`'s `open_card`/`resolve_card` own *when* a card opens
//! or closes; this module only renders). Mirrors what the live path's
//! `collab_card::open_card` / `collab_resolve::resolve_card` emit
//! incrementally, but in one pass over the already-loaded child items.

use std::collections::HashMap;

use mainframe_types::chat::{ChatMessage, ChatMessageType};

use crate::collab_identity::{card_task_line, card_title};
use crate::history::{collab_agent_tool_use, make_message, tool_result_block, with_parent};
use crate::history_convert::convert_thread_items;
use crate::item_types::ThreadItem;
use crate::thread_registry::AgentMetadata;
use crate::types::ThreadReadTurn;

/// The child threads a conversion nests: each one's items, and its turns when
/// they are known, so each step carries its own child's turn (#467).
#[derive(Clone, Copy)]
pub struct ChildSources<'a> {
    pub(crate) items: &'a HashMap<String, Vec<ThreadItem>>,
    pub(crate) turns: Option<&'a HashMap<String, Vec<ThreadReadTurn>>>,
    pub(crate) rollout_briefs: Option<&'a HashMap<String, String>>,
}

impl<'a> From<&'a HashMap<String, Vec<ThreadItem>>> for ChildSources<'a> {
    fn from(items: &'a HashMap<String, Vec<ThreadItem>>) -> Self {
        Self {
            items,
            turns: None,
            rollout_briefs: None,
        }
    }
}

impl<'a> From<&'a crate::history_load::Children> for ChildSources<'a> {
    fn from(children: &'a crate::history_load::Children) -> Self {
        Self {
            items: &children.items,
            turns: Some(&children.turns),
            rollout_briefs: children.rollout_briefs.as_ref(),
        }
    }
}

/// Opens a card: emits its `CollabAgent` tool_use, then the child's own
/// converted messages tagged with the card (skipping the child's user-prompt
/// echo), as the live path emits them.
pub(crate) struct SubAgentCard<'a> {
    pub(crate) chat_id: &'a str,
    pub(crate) card_id: &'a str,
    pub(crate) child_thread_id: &'a str,
    pub(crate) agent_path: Option<&'a str>,
    pub(crate) prompt: Option<&'a str>,
    pub(crate) children: ChildSources<'a>,
    pub(crate) agent_meta_by_thread: &'a HashMap<String, AgentMetadata>,
}

pub(crate) fn emit_sub_agent_card(
    messages: &mut Vec<ChatMessage>,
    SubAgentCard {
        chat_id,
        card_id,
        child_thread_id,
        agent_path,
        prompt,
        children,
        agent_meta_by_thread,
    }: SubAgentCard<'_>,
) {
    let title = card_title(agent_meta_by_thread.get(child_thread_id), agent_path);
    let name = crate::collab_identity::agent_name(agent_meta_by_thread.get(child_thread_id));
    let prompt_text = prompt
        .filter(|prompt| !prompt.trim().is_empty())
        .map(str::to_owned)
        .or_else(|| first_child_input(children.items.get(child_thread_id)?))
        .unwrap_or_default();
    let description = card_task_line(Some(prompt_text.as_str()).filter(|p| !p.is_empty()), &title);

    messages.push(make_message(
        card_id,
        chat_id,
        ChatMessageType::Assistant,
        vec![collab_agent_tool_use(
            card_id,
            &prompt_text,
            &description,
            &title,
            name.as_deref(),
        )],
    ));
    let Some(child_items) = children.items.get(child_thread_id) else {
        return;
    };
    // The child's own steps follow under the card, each the message live
    // emits for it, with the same id and its own thread's turn, so live and
    // reopened agree (#467). The turns are looked up in this child alone, so
    // another child's step at the same id never lends it its turn.
    let steps = children
        .turns
        .and_then(|turns| turns.get(child_thread_id))
        .map(|turns| crate::presentation_history::membership(turns, child_thread_id))
        .unwrap_or_default();
    let empty = HashMap::new();
    for mut message in convert_thread_items(child_items, chat_id, children, &empty) {
        if message.r#type == ChatMessageType::User {
            continue;
        }
        message.content = message
            .content
            .into_iter()
            .map(|block| with_parent(block, card_id))
            .collect();
        crate::presentation_history::stamp_child_step(&mut message, &steps, card_id);
        messages.push(message);
    }
}

fn first_child_input(items: &[ThreadItem]) -> Option<String> {
    items.iter().find_map(|item| match item {
        ThreadItem::UserMessage(user) => Some(crate::history_convert::user_message_text(user)),
        _ => None,
    })
}

/// Closes a card with its `tool_result`.
pub(crate) fn emit_sub_agent_result(
    messages: &mut Vec<ChatMessage>,
    chat_id: &str,
    card_id: &str,
    content: &str,
    is_error: bool,
) {
    messages.push(make_message(
        &format!("{card_id}:result"),
        chat_id,
        ChatMessageType::ToolResult,
        vec![tool_result_block(card_id, content, is_error, None)],
    ));
}

/// The child thread's last non-empty `agentMessage` text — the reload-path
/// counterpart to the live path's `last_message`, used when
/// `agentsStates` carries no message for this child.
pub(crate) fn child_last_message(items: Option<&Vec<ThreadItem>>) -> Option<String> {
    items?.iter().rev().find_map(|item| match item {
        ThreadItem::AgentMessage(m) if !m.text.is_empty() => Some(m.text.clone()),
        _ => None,
    })
}
