//! Delegated task cards: which call shows each task, over the whole
//! transcript. A task's result links to its card wherever the card sits, so
//! the index is never bounded by the turn or the window being encoded; the
//! desktop's `absorbedTaskResults` reads it the same way (the last card for
//! a task wins).

use std::cell::OnceCell;
use std::collections::HashMap;

use mainframe_types::content::LeafContent;
use mainframe_types::display::{DisplayContent, DisplayMessage, DisplayMessageType, DisplayNode};

use super::turn_facts::{DELEGATE_TOOL, delegate_task_id, task_results};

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

/// The card index a stamp pass reads: built from the whole transcript the
/// first time a task result asks, or one a caller keeps (`LiveTurns`).
pub(crate) enum TaskCards<'a> {
    Lazy(&'a [DisplayMessage], OnceCell<CardIndex>),
    Kept(&'a CardIndex),
}

impl<'a> TaskCards<'a> {
    /// Built from `messages`, the whole transcript, when first needed.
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

/// The tasks whose results a user message delivers.
fn delivered(message: &DisplayMessage) -> Vec<String> {
    if message.r#type != DisplayMessageType::User {
        return Vec::new();
    }
    let text: String = message
        .content
        .iter()
        .filter_map(|entry| match entry {
            DisplayContent::Leaf(LeafContent::Text { text, .. }) => Some(text.as_str()),
            _ => None,
        })
        .collect();
    task_results(&text)
}

/// Whether every task result in `messages` finds its card in `messages`:
/// what a partial list must hold so its stamps match the whole transcript's.
pub fn task_results_resolved(messages: &[DisplayMessage]) -> bool {
    let wanted: Vec<String> = messages.iter().flat_map(delivered).collect();
    if wanted.is_empty() {
        return true;
    }
    let cards = TaskCards::of(messages);
    wanted.iter().all(|task| cards.get(task).is_some())
}
