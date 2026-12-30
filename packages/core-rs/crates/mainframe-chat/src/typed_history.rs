//! A provider's transcript holds each turn as the provider read it: the
//! instructions, private context, referenced file and session folders, then
//! the typed text. Only the typed text is the message. Every history load
//! passes through here, so no reader of a chat's messages (sharing, a shared
//! bot's transcript, forks, moves, exports, other agents) sees the rest.

use std::borrow::Cow;

use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::content::LeafContent;
use mainframe_types::project_bots::strip_instructions;

use crate::handoff::strip_marker;

/// `messages` with each prompt cut back to what was typed, as the live
/// message holds it. A leading handoff marker stays for the segment split.
#[must_use]
pub fn typed_history(mut messages: Vec<ChatMessage>) -> Vec<ChatMessage> {
    for message in messages.iter_mut().filter(|m| opens_with_blocks(m)) {
        message.content.retain_mut(|block| match block {
            MessageContent::Leaf(LeafContent::Text { text, .. }) => keep_typed(text),
            _ => true,
        });
    }
    messages
}

/// [`typed_history`] of a shared transcript, copied only when it has a
/// prompt to cut.
pub(crate) fn typed_view(messages: &[ChatMessage]) -> Cow<'_, [ChatMessage]> {
    if messages.iter().any(opens_with_blocks) {
        Cow::Owned(typed_history(messages.to_vec()))
    } else {
        Cow::Borrowed(messages)
    }
}

fn opens_with_blocks(message: &ChatMessage) -> bool {
    message.r#type == ChatMessageType::User
        && message.content.iter().any(|block| match block {
            MessageContent::Leaf(LeafContent::Text { text, .. }) => blocks_in(text).is_some(),
            _ => false,
        })
}

/// Where the leading blocks sit in `text`: after any handoff marker.
fn blocks_in(text: &str) -> Option<std::ops::Range<usize>> {
    let sent = strip_marker(text);
    let typed = strip_instructions(sent);
    (typed.len() < sent.len()).then(|| text.len() - sent.len()..text.len() - typed.len())
}

/// Cuts the blocks from `text`; false when nothing was typed after them.
fn keep_typed(text: &mut String) -> bool {
    let Some(blocks) = blocks_in(text) else {
        return true;
    };
    text.replace_range(blocks, "");
    !text.is_empty()
}

#[cfg(test)]
#[path = "typed_history_tests.rs"]
mod tests;
