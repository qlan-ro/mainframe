use super::*;
use mainframe_types::sync::LockExt as _;
use mainframe_types::turn_context::{needs_context, turn_preamble};

/// Everything the plain-text tail needs from attachment processing, with the
/// typed text already folded in.
pub(super) struct Outgoing {
    pub(super) images: Vec<ImageInput>,
    pub(super) attachment_previews: Vec<serde_json::Value>,
    pub(super) message_content: Vec<MessageContent>,
    pub(super) text: String,
    /// The text of attached files, which `text` also holds.
    pub(super) prefix: String,
}

/// What a turn's provider reads before the typed text, and whether the
/// sender's private context shaped it.
pub(super) struct Preamble {
    block: Option<String>,
    pub(super) private: bool,
    /// Goes out even ahead of a provider command, which then runs as prose.
    required: bool,
}

impl Preamble {
    fn apply(&self, text: String) -> String {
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
        source: TurnSource<'_>,
    ) -> Result<Outgoing, SendError> {
        let preamble = self.turn_preamble(chat_id, source)?;
        let mut outgoing = self
            .prepare_typed(chat_id, content, attachment_ids, blocks)
            .await;
        outgoing.text = self.preface(chat_id, &preamble, outgoing.text);
        Ok(outgoing)
    }

    /// The outgoing message with no preamble.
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
        let text = self.with_files(chat_id, &prefix, content);
        Outgoing {
            images,
            attachment_previews,
            message_content,
            text,
            prefix,
        }
    }

    /// `content` behind its attached files, or ahead of them when the provider
    /// runs it as a command, whose name ends only at a space.
    pub(super) fn with_files(&self, chat_id: &str, files: &str, content: &str) -> String {
        if files.is_empty() {
            content.to_string()
        } else if content.is_empty() {
            files.to_string()
        } else if self.runs_as_command(chat_id, content) {
            format!("{} {files}", content.trim_end())
        } else {
            format!("{files}\n\n{content}")
        }
    }

    /// `text` behind `preamble`, or bare when the provider runs it as a
    /// command, which it does only when nothing precedes the slash.
    pub(super) fn preface(&self, chat_id: &str, preamble: &Preamble, text: String) -> String {
        if !preamble.required && self.runs_as_command(chat_id, &text) {
            text
        } else {
            preamble.apply(text)
        }
    }

    pub(super) fn runs_as_command(&self, chat_id: &str, text: &str) -> bool {
        let name = text
            .strip_prefix('/')
            .and_then(|rest| rest.split_whitespace().next())
            .filter(|name| !text[1..].starts_with(char::is_whitespace) && !name.contains('/'));
        name.is_some_and(|name| {
            self.get_session_for_chat(chat_id)
                .is_some_and(|session| session.reads_slash_commands())
                && self
                    .get_provider_commands(chat_id)
                    .is_none_or(|known| known.iter().any(|command| command.name == name))
        })
    }

    /// A bot chat's instructions, the sender's private context and the
    /// session's additional folders, which the provider reads first; the
    /// stored user message keeps only what was typed. A turn that carries
    /// context or a file is refused rather than sent without them. No client
    /// sends a task result, so in a copy of a shared project it goes without
    /// the stored project instructions, which the team's replace.
    pub(super) fn turn_preamble(
        &self,
        chat_id: &str,
        source: TurnSource<'_>,
    ) -> Result<Preamble, SendError> {
        let (context, from_task) = match source {
            TurnSource::Client(context) => (context, false),
            TurnSource::TaskResult => (None, true),
        };
        let carries = context.is_some_and(|c| !c.is_empty());
        let mut bot = match self.shared.deps.turn_instructions(chat_id) {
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
        if let Some(bot) = bot.as_mut().filter(|bot| from_task && bot.linked) {
            bot.project.clear();
        }
        let shared = bot.as_ref().is_some_and(|bot| bot.shared);
        let references = context.is_some_and(|c| c.file_reference.is_some());
        if shared && references {
            return Err(SendError::ReferenceNotShared);
        }
        let private = context.is_some_and(|c| needs_context(bot.as_ref(), c));
        let folders = self.get_active(chat_id).and_then(|cell| {
            let chat = &cell.lock_recover().chat;
            Some((
                chat.worktree_path
                    .clone()
                    .or_else(|| chat.bound_project_path.clone())?,
                chat.input_folders.clone()?,
            ))
        });
        let block = mainframe_types::session_folders::after(turn_preamble(bot, context), folders);
        Ok(Preamble {
            block,
            private,
            required: shared || references,
        })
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
