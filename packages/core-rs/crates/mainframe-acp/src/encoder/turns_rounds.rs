//! A delegated task's rounds on its own transcript's stamps (#555).

use std::ops::Range;

use mainframe_types::display::DisplayMessage;

use crate::turn_window::is_prompt;

/// Numbers the rounds of a delegated task's transcript as its turns are read
/// in order, as a sub-agent's are (`stamp_agent_rounds`), so the parent's
/// row reads both alike: a round begins at each turn a visible prompt opens
/// (`is_prompt`, the task or a follow-up); a turn a delivered result or a
/// hidden prompt opens keeps the round before it. Other chats carry no
/// rounds. A list that starts after the task's prompt (a first window) is
/// not known to be one, and gets its rounds when the whole list loads.
pub(crate) struct Rounds {
    prompts: u32,
}

impl Rounds {
    /// `Some` for a delegated task's transcript.
    pub(crate) fn of(messages: &[DisplayMessage]) -> Option<Self> {
        is_delegated(messages).then_some(Self { prompts: 0 })
    }

    /// The round of the next turn, `messages[span]`.
    pub(crate) fn next(&mut self, messages: &[DisplayMessage], span: Range<usize>) -> u32 {
        if messages[span].iter().any(is_prompt) {
            self.prompts += 1;
        }
        self.prompts.saturating_sub(1)
    }

    /// The round of a turn that ends at `end`, from the transcript's prompt
    /// ordinals.
    pub(crate) fn at(prompts: &std::collections::BTreeSet<usize>, end: usize) -> u32 {
        let opened = prompts.range(..end).count();
        u32::try_from(opened.saturating_sub(1)).unwrap_or(u32::MAX)
    }
}

/// Whether `messages` is a delegated task's own transcript: its first
/// prompt is the task `delegate_task` sent (`kind="task"`).
pub(crate) fn is_delegated(messages: &[DisplayMessage]) -> bool {
    use mainframe_types::content::LeafContent;
    use mainframe_types::display::{DisplayContent, DisplayMessageType};

    let Some(first) = messages
        .iter()
        .find(|message| message.r#type == DisplayMessageType::User)
    else {
        return false;
    };
    first.content.iter().any(|block| match block {
        DisplayContent::Leaf(LeafContent::Text { text, .. }) => {
            let text = text.trim_start();
            text.starts_with("<mainframe-agent-message ")
                && text
                    .split_once('>')
                    .is_some_and(|(open, _)| open.contains("kind=\"task\""))
        }
        _ => false,
    })
}
