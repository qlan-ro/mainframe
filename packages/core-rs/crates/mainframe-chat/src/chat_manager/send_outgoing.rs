use super::*;
use mainframe_types::sync::LockExt as _;
use mainframe_types::turn_context::{TurnContext, takes_private_context, turn_preamble};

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

/// What a turn's provider reads before the typed text, and whether the
/// sender's private context shaped it.
pub(super) struct Preamble {
    block: Option<String>,
    pub(super) private: bool,
}

impl Preamble {
    pub(super) fn apply(&self, text: String) -> String {
        match &self.block {
            Some(block) => mainframe_types::project_bots::prepend_instructions(block, &text),
            None => text,
        }
    }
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
    ) -> Result<Outgoing, SendError> {
        let preamble = self.turn_preamble(chat_id, context)?;
        let mut outgoing = self
            .prepare_typed(chat_id, content, attachment_ids, blocks)
            .await;
        outgoing.text = preamble.apply(outgoing.text);
        Ok(outgoing)
    }

    /// The outgoing message with no preamble: attached files, then `content`.
    pub(super) async fn prepare_typed(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        blocks: Option<&[LeafContent]>,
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
        Outgoing {
            images,
            attachment_previews,
            message_content,
            text,
            prefix,
        }
    }

    /// A bot chat's instructions, the sender's private context and the
    /// session's additional folders, which the provider reads first; the
    /// stored user message keeps only what was typed. A turn that carries
    /// context or a file is refused rather than sent without them.
    pub(super) fn turn_preamble(
        &self,
        chat_id: &str,
        context: Option<&TurnContext>,
    ) -> Result<Preamble, SendError> {
        let carries = context.is_some_and(|c| !c.is_empty());
        let bot = match self.shared.deps.turn_instructions(chat_id) {
            Ok(bot) => bot,
            Err(error) if carries => {
                tracing::warn!(chat_id, %error, "turn instructions unavailable; send refused");
                return Err(SendError::ContextUnavailable);
            }
            Err(error) => {
                tracing::warn!(chat_id, %error, "turn instructions unavailable; sending without them");
                None
            }
        };
        if bot.as_ref().is_some_and(|bot| bot.shared)
            && context.is_some_and(|c| c.file_reference.is_some())
        {
            return Err(SendError::ReferenceNotShared);
        }
        let private = carries && takes_private_context(bot.as_ref());
        let folders = self.get_active(chat_id).and_then(|cell| {
            let chat = &cell.lock_recover().chat;
            Some((
                chat.bound_project_path.clone()?,
                chat.input_folders.clone()?,
            ))
        });
        let block = mainframe_types::session_folders::after(turn_preamble(bot, context), folders);
        Ok(Preamble { block, private })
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
