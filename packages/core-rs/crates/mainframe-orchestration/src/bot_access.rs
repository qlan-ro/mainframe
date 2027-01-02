//! What a bot's conversation keeps out: a shared bot's agent stays inside its
//! own conversation, and no agent drives a bot's conversation from outside.

use crate::calls::CallCtx;
use crate::errors::{ErrorCode, PortError, ToolError};
use crate::ports::BotKind;
use crate::service::OrchestrationService;
use crate::tools::Tool;

pub(crate) const BOT_TARGET: &str = "This is a bot’s conversation, so agents can’t write into or \
    interrupt it. A project’s coordinator can suggest a question with handoff_propose. Otherwise \
    ask the user to consult the bot.";

/// Why no agent and no external client may drive a bot's conversation.
#[must_use]
pub fn bot_target_refusal() -> ToolError {
    ToolError::new(ErrorCode::ChatNotSendable, BOT_TARGET)
}

impl OrchestrationService {
    /// Refuses what the catalogue leaves out for the caller's kind of chat. A
    /// shared bot's conversations are ordinary chats of one project, so the
    /// project scope alone would let one member reach another's.
    pub(crate) async fn refuse_unoffered(
        &self,
        ctx: &CallCtx,
        tool: Tool,
    ) -> Result<(), ToolError> {
        if tool.open_to_shared_bots() {
            return Ok(());
        }
        let bot = self.move_requests.bot_kind(&ctx.caller.chat_id).await?;
        if bot == Some(BotKind::Shared) {
            return Err(ToolError::invalid(format!(
                "A shared bot can’t use {}. Do the work in this conversation.",
                tool.name()
            )));
        }
        if tool == Tool::ChatArchive && bot.is_none() {
            return Err(ToolError::invalid(
                "Only a project’s bots and the personal assistant can archive sessions.",
            ));
        }
        if tool == Tool::ResultShow && bot != Some(BotKind::Assistant) {
            return Err(ToolError::invalid(
                "Only a coordinator or the personal assistant can use result_show, in its own \
                 conversation with the user. Put the result in your answer.",
            ));
        }
        Ok(())
    }

    /// The bot whose catalogue `chat_id` gets. While bots can't be read it
    /// gets the smallest one.
    pub(crate) async fn catalogue_bot(&self, chat_id: &str) -> Option<BotKind> {
        let bot = self.move_requests.bot_kind(chat_id).await;
        bot.unwrap_or(Some(BotKind::Shared))
    }

    pub(crate) async fn is_bot(&self, chat_id: &str) -> Result<bool, PortError> {
        Ok(self.move_requests.bot_kind(chat_id).await?.is_some())
    }

    pub(crate) async fn refuse_bot_target(&self, chat_id: &str) -> Result<(), ToolError> {
        if self.is_bot(chat_id).await? {
            return Err(bot_target_refusal());
        }
        Ok(())
    }
}
