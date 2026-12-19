use super::*;
use mainframe_types::sync::LockExt as _;
use mainframe_types::turn_context::TurnContext;

/// Everything the plain-text tail needs from attachment processing, with the
/// typed text already folded in.
pub(super) struct Outgoing {
    pub(super) images: Vec<ImageInput>,
    pub(super) attachment_previews: Vec<serde_json::Value>,
    pub(super) message_content: Vec<MessageContent>,
    pub(super) text: String,
    /// The text of attached files, which `text` opens with.
    pub(super) prefix: String,
}

impl ChatManager {
    /// `blocks`, when given, is what the user message shows in place of
    /// `content`; the agent still reads `content`.
    pub(super) async fn prepare_outgoing(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        blocks: Option<&[LeafContent]>,
        context: Option<&TurnContext>,
    ) -> Outgoing {
        let ProcessedAttachments {
            images,
            mut message_content,
            text_prefix,
            attachment_previews,
        } = match attachment_ids {
            Some(ids) if !ids.is_empty() => {
                self.shared.deps.process_attachments(chat_id, ids).await
            }
            _ => ProcessedAttachments::default(),
        };
        message_content.extend(typed_content(content, blocks));
        let prefix = text_prefix.join("\n");
        let text = if prefix.is_empty() {
            content.to_string()
        } else if content.is_empty() {
            prefix.clone()
        } else {
            format!("{prefix}\n\n{content}")
        };
        let text = self.with_turn_instructions(chat_id, text, context);
        Outgoing {
            images,
            attachment_previews,
            message_content,
            text,
            prefix,
        }
    }

    /// The provider reads a bot chat's instructions, the sender's private
    /// context and the session's additional folders first; the stored user
    /// message keeps only what was typed.
    fn with_turn_instructions(
        &self,
        chat_id: &str,
        text: String,
        context: Option<&TurnContext>,
    ) -> String {
        let preamble = self
            .shared
            .deps
            .turn_instructions(chat_id, context)
            .unwrap_or_else(|error| {
                tracing::warn!(chat_id, %error, "turn instructions unavailable; sending without them");
                None
            });
        let folders = self.get_active(chat_id).and_then(|cell| {
            let chat = &cell.lock_recover().chat;
            Some((
                chat.bound_project_path.clone()?,
                chat.input_folders.clone()?,
            ))
        });
        match mainframe_types::session_folders::after(preamble, folders) {
            Some(block) => mainframe_types::project_bots::prepend_instructions(&block, &text),
            None => text,
        }
    }
}

/// The user message's typed part: `blocks` in order, or else `content` as
/// one text block.
fn typed_content(content: &str, blocks: Option<&[LeafContent]>) -> Vec<MessageContent> {
    match blocks {
        Some(blocks) => blocks.iter().cloned().map(MessageContent::Leaf).collect(),
        None if content.is_empty() => Vec::new(),
        None => vec![MessageContent::Leaf(LeafContent::Text {
            text: content.to_string(),
            parent_tool_use_id: None,
        })],
    }
}
