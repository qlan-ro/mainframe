//! The permission handler's error type.

use mainframe_adapter_api::AdapterError;

/// Errors surfaced by permission handling. Strings cross the wire, copied verbatim.
#[derive(Debug, thiserror::Error)]
pub enum PermissionError {
    #[error(transparent)]
    Store(#[from] mainframe_types::seam_error::SeamError),
    /// The chat has no live session to answer the gate on.
    #[error("This session isn’t running, so it can’t take the answer ({0})")]
    NoSession(String),
    /// A Stop in flight holds the request: it is settled if the Stop works
    /// and open again if it fails.
    #[error("The session is stopping; answer again if the request stays open")]
    Stopping(String),
    /// Another client's answer is on its way and may still fail.
    #[error("Another answer to this request is already being sent")]
    AlreadyAnswering,
    /// Clearing the context ends the session that runs this work.
    #[error(
        "{0} is still running background agents or commands, and clearing the context would end them. \
         Wait for them to finish, or approve the plan without Clear context."
    )]
    BackgroundWork(String),
    /// The session that is ended holds the only copy of what was planned.
    #[error(
        "This plan has no text to start a cleared session with. Approve it without Clear context, \
         or ask for the plan in writing first."
    )]
    NoPlanText,
    #[error("{0}")]
    ReadOnly(String),
    /// The running session can't switch to the mode the plan was approved with.
    #[error(transparent)]
    ModeRefused(AdapterError),
    /// The ACP facade was built without a chat manager to route answers to.
    #[error("chat manager unavailable")]
    ManagerUnavailable,
    #[error("Could not restart the session: {0}")]
    Restart(#[source] crate::lifecycle_manager::LifecycleError),
    #[error(transparent)]
    Adapter(#[from] AdapterError),
}
