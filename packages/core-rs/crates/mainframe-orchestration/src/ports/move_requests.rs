//! Moves an agent suggests for its own chat. A suggestion only waits for the
//! user, who confirms or declines it in the chat.

use crate::errors::{PortError, ToolError};
use mainframe_types::BoxFuture;
use mainframe_types::session_move::NewMoveRequest;

/// A refused suggestion is [`PortError::Public`], so the model can tell the user.
pub trait MoveRequests: Send + Sync {
    /// Whether `chat_id` is a bot's conversation, which never sees
    /// `chat_move_propose`.
    fn is_bot(&self, chat_id: &str) -> BoxFuture<'_, Result<bool, PortError>>;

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
    fn is_bot(&self, _chat_id: &str) -> BoxFuture<'_, Result<bool, PortError>> {
        Box::pin(async { Ok(false) })
    }

    fn propose(&self, _: &str, _: NewMoveRequest) -> BoxFuture<'_, Result<String, PortError>> {
        Box::pin(async {
            Err(PortError::Public(ToolError::invalid(
                "Moves are unavailable here.",
            )))
        })
    }
}
