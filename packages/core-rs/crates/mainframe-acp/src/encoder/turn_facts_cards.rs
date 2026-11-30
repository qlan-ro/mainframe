//! Delegated task cards: which call shows each task, over the list being
//! encoded. A task's result links to its card wherever the card sits in that
//! list, so the index is never bounded by the turn; the desktop's
//! `absorbedTaskResults` reads its loaded history the same way (the last card
//! for a task wins). A first window built from the adapter's newest pages
//! holds only part of the transcript: a result whose card lies before it goes
//! unlinked (its own row) until the full history loads and the hub re-stamps
//! it (`FacadeHub::restamp_window`). The result names only its task, never the
//! card's call, so no id on the result can stand in for the index.

use std::cell::OnceCell;
use std::collections::HashMap;

use mainframe_types::display::{DisplayContent, DisplayMessage, DisplayMessageType, DisplayNode};

use super::turn_facts::{DELEGATE_TOOL, delegate_task_id};

/// One container's cards: `(task, call)`, in order.
pub(crate) type Cards = Vec<(String, String)>;

/// Task → the call of its last card.
pub(crate) type CardIndex = HashMap<String, String>;

/// The task cards `message` holds: each top-level `delegate_task` call that
/// did not fail and whose result names its task.
pub(crate) fn cards_in(message: &DisplayMessage) -> Cards {
    fn visit(content: &[DisplayContent], out: &mut Cards) {
        for entry in content {
            match entry {
                DisplayContent::Node(DisplayNode::ToolCall {
                    id,
                    name,
                    result: Some(result),
                    ..
                }) if name == DELEGATE_TOOL && !result.is_error => {
                    if let Some(task) = delegate_task_id(&result.content) {
                        out.push((task, id.clone()));
                    }
                }
                DisplayContent::Node(DisplayNode::ToolGroup { calls }) => visit(calls, out),
                _ => {}
            }
        }
    }
    let mut out = Vec::new();
    if message.r#type == DisplayMessageType::Assistant {
        visit(&message.content, &mut out);
    }
    out
}

/// The index of `cards`, read in transcript order.
pub(crate) fn index<'a>(cards: impl IntoIterator<Item = &'a Cards>) -> CardIndex {
    let mut out = CardIndex::new();
    for (task, call) in cards.into_iter().flatten() {
        out.insert(task.clone(), call.clone());
    }
    out
}

/// The card index a stamp pass reads: built from the whole encoded list the
/// first time a task result asks, or one a caller keeps (`LiveTurns`).
pub(crate) enum TaskCards<'a> {
    Lazy(&'a [DisplayMessage], OnceCell<CardIndex>),
    Kept(&'a CardIndex),
}

impl<'a> TaskCards<'a> {
    /// Built from `messages`, the whole encoded list, when first needed.
    pub(crate) fn of(messages: &'a [DisplayMessage]) -> Self {
        Self::Lazy(messages, OnceCell::new())
    }

    pub(crate) fn get(&self, task: &str) -> Option<&String> {
        match self {
            Self::Lazy(messages, built) => built
                .get_or_init(|| index(&messages.iter().map(cards_in).collect::<Vec<_>>()))
                .get(task),
            Self::Kept(index) => index.get(task),
        }
    }
}
