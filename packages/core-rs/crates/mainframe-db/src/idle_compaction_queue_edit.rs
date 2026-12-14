//! Rewriting the text of a queued input.

use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;
use mainframe_types::skill::SkillInvocation;

use super::{QueuedCommand, QueuedInput};

impl QueuedInput {
    /// A rewrite replaces everything the user typed, and what that text ran:
    /// `command` and `skill` are what the new text runs. A resource link has
    /// no text to rewrite, so it goes with the text around it.
    pub fn edit_content(
        &mut self,
        content: &str,
        command: Option<QueuedCommand>,
        skill: Option<SkillInvocation>,
    ) {
        let blocks = &mut self.message.content;
        if blocks.iter().any(is_resource_link) {
            blocks.retain(|block| !is_typed(block));
        } else if !self.content.is_empty()
            && let Some(MessageContent::Leaf(LeafContent::Text { text, .. })) = blocks.last()
            && text == &self.content
        {
            blocks.pop();
        }
        if !content.is_empty() {
            self.message
                .content
                .push(MessageContent::Leaf(LeafContent::Text {
                    text: content.to_owned(),
                    parent_tool_use_id: None,
                }));
        }
        self.prepared_text = match (self.text_prefix.is_empty(), content.is_empty()) {
            (true, _) => content.to_owned(),
            (false, true) => self.text_prefix.clone(),
            (false, false) => format!("{}\n\n{content}", self.text_prefix),
        };
        self.content = content.to_owned();
        self.command = command;
        self.skill = skill;
    }
}

fn is_resource_link(block: &MessageContent) -> bool {
    matches!(
        block,
        MessageContent::Leaf(LeafContent::ResourceLink { .. })
    )
}

fn is_typed(block: &MessageContent) -> bool {
    is_resource_link(block) || matches!(block, MessageContent::Leaf(LeafContent::Text { .. }))
}
