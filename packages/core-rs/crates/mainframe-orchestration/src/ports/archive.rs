//! Archiving sessions that are over, and bringing one back for a new message.

use crate::errors::{PortError, ToolError};
use mainframe_types::BoxFuture;

/// A session that stays as it is is [`PortError::Public`] with the reason.
pub trait SessionArchive: Send + Sync {
    /// The addresses of the pull requests the session created, once all are merged or closed.
    /// Asks GitHub, so it can take a while.
    fn closed_prs<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<Vec<String>, PortError>>;

    /// Archives a session an agent started, once nothing in it is open. `closed` comes from
    /// [`closed_prs`](Self::closed_prs). One that is archived already is no error.
    fn archive_finished<'a>(
        &'a self,
        chat_id: &'a str,
        closed: &'a [String],
    ) -> BoxFuture<'a, Result<(), PortError>>;

    /// Brings an archived session back to the list, able to take a message.
    fn restore<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<(), PortError>>;
}

/// The service's default until the daemon attaches its own.
pub(crate) struct NoArchive;

fn unavailable<T: Send + 'static>() -> BoxFuture<'static, Result<T, PortError>> {
    Box::pin(async {
        Err(PortError::Public(ToolError::invalid(
            "The archive is unavailable here.",
        )))
    })
}

impl SessionArchive for NoArchive {
    fn closed_prs<'a>(&'a self, _: &'a str) -> BoxFuture<'a, Result<Vec<String>, PortError>> {
        unavailable()
    }

    fn archive_finished<'a>(
        &'a self,
        _: &'a str,
        _: &'a [String],
    ) -> BoxFuture<'a, Result<(), PortError>> {
        unavailable()
    }

    fn restore<'a>(&'a self, _: &'a str) -> BoxFuture<'a, Result<(), PortError>> {
        unavailable()
    }
}
