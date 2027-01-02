//! Moves an agent suggests for its own chat. A suggestion only waits for the
//! user, who confirms or declines it in the chat.

use crate::errors::{PortError, ToolError};
use mainframe_types::BoxFuture;
use mainframe_types::orchestration_chat::OpenedBy;
use mainframe_types::session_move::NewMoveRequest;

/// Whose conversation a bot's chat is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BotKind {
    /// The user's own coordinator or personal assistant, in its direct conversation.
    Assistant,
    /// A specialist, a consult or a handoff. Whoever asked gets only its text.
    Private,
    /// Other project members use it, and see nothing but this conversation.
    Shared,
}

/// A refused suggestion is [`PortError::Public`], so the model can tell the user.
pub trait MoveRequests: Send + Sync {
    /// The kind of bot whose conversation `chat_id` is, if it is one.
    fn bot_kind(&self, chat_id: &str) -> BoxFuture<'_, Result<Option<BotKind>, PortError>>;

    /// Who opened `chat_id`, also through other chats.
    fn opened_by(&self, chat_id: &str) -> BoxFuture<'_, Result<OpenedBy, PortError>>;

    /// Records the request for `chat_id` and returns its id, or the id of the
    /// one already waiting there.
    fn propose(
        &self,
        chat_id: &str,
        request: NewMoveRequest,
    ) -> BoxFuture<'_, Result<String, PortError>>;
}

/// The service's default until the daemon attaches its store.
pub(crate) struct NoMoveRequests;

impl MoveRequests for NoMoveRequests {
    fn bot_kind(&self, _chat_id: &str) -> BoxFuture<'_, Result<Option<BotKind>, PortError>> {
        Box::pin(async { Ok(None) })
    }

    fn opened_by(&self, _chat_id: &str) -> BoxFuture<'_, Result<OpenedBy, PortError>> {
        Box::pin(async { Ok(OpenedBy::default()) })
    }

    fn propose(&self, _: &str, _: NewMoveRequest) -> BoxFuture<'_, Result<String, PortError>> {
        Box::pin(async {
            Err(PortError::Public(ToolError::invalid(
                "Moves are unavailable here.",
            )))
        })
    }
}
