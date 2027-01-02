//! Archiving sessions that are over, and bringing one back for a new message.

use crate::errors::{PortError, ToolError};
use mainframe_types::BoxFuture;

/// A session that stays as it is is [`PortError::Public`] with the reason.
pub trait SessionArchive: Send + Sync {
    /// Archives a session an agent started, once nothing in it is open. One that is archived
    /// already is no error.
    fn archive_finished<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<(), PortError>>;

    /// Brings an archived session back to the list, able to take a message.
    fn restore<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<(), PortError>>;
}

/// The service's default until the daemon attaches its own.
pub(crate) struct NoArchive;

fn unavailable() -> BoxFuture<'static, Result<(), PortError>> {
    Box::pin(async {
        Err(PortError::Public(ToolError::invalid(
            "The archive is unavailable here.",
        )))
    })
}

impl SessionArchive for NoArchive {
    fn archive_finished<'a>(&'a self, _: &'a str) -> BoxFuture<'a, Result<(), PortError>> {
        unavailable()
    }

    fn restore<'a>(&'a self, _: &'a str) -> BoxFuture<'a, Result<(), PortError>> {
        unavailable()
    }
}
