//! A shared bot's agent stays inside its own conversation.

use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::ports::BotKind;
use crate::service::OrchestrationService;
use crate::tools::Tool;

impl OrchestrationService {
    /// A shared bot's conversations are ordinary chats of one project, so the
    /// project scope alone would let one member reach another's.
    pub(crate) async fn refuse_shared_bot_caller(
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
        Ok(())
    }
}
