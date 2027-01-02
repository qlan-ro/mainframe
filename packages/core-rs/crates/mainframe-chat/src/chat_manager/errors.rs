//! Command metadata plus the error/parameter types `send_message` and its
//! sibling delegations surface across the wire.
use super::*;
use mainframe_types::http_status::{HttpStatus, NotFound, StatusKind};
use mainframe_types::seam_error::SeamError;

/// A Mainframe built-in a prompt runs: its name and the input typed after it.
#[derive(Debug, Clone)]
pub struct CommandMeta {
    pub name: String,
    pub args: Option<String>,
}

/// What a prompt's `/name` runs besides the text the agent reads.
#[derive(Debug, Clone)]
pub enum Invocation {
    /// The daemon expands the built-in in place of the text.
    Builtin(CommandMeta),
    /// The runtime runs the skill alongside the text as typed.
    Skill(mainframe_types::skill::SkillInvocation),
}

/// Error surfaced by `sendMessage`/queue ops. The texts cross the wire.
#[derive(Debug, thiserror::Error)]
pub enum SendError {
    #[error("Mainframe is restarting to finish an update. Send the message again in a moment.")]
    Restarting,
    #[error("Queued message is gone")]
    QueuedMessageGone,
    /// Send now named a row that is no longer the queue head waiting for
    /// background agents (the hold ended, or the head changed).
    #[error("This queued message is no longer waiting for background agents.")]
    SendNowStale,
    #[error("Chat {0} not running")]
    NotRunning(String),
    #[error("Chat {0}'s adapter cannot steer a running turn")]
    SteerUnsupported(String),
    #[error("Chat {0} has no active turn")]
    NoActiveTurn(String),
    /// A steer that must join a running turn named a built-in or a skill
    /// selection, which only ever starts a turn of its own.
    #[error("A command runs in a turn of its own, so it cannot join a running turn")]
    CommandNotSteerable,
    /// The message plus the context handoff exceeds the target provider's
    /// budget. Carries the provider's display name.
    #[error(
        "This message is too large to send with {0}'s context handoff. Shorten it or remove attachments."
    )]
    HandoffTooLarge(String),
    /// Mainframe's own queue stores what it holds, and a referenced file is
    /// never stored, so such a prompt is refused instead of held.
    #[error(
        "A message with a file reference can’t wait in the queue. Send it again once the session is idle."
    )]
    ReferenceNotHeld,
    /// The prompt may only start a turn at once, and the session is busy.
    #[error("This session is still working. Send the message again once it has finished.")]
    NotIdle,
    /// Teammates read a shared session, so a referenced file never reaches it.
    #[error(
        "A file reference can’t be sent to a shared session, where teammates can read it. Remove the file and send again."
    )]
    ReferenceNotShared,
    /// The session's instructions could not be read, and a prompt that carries
    /// the sender's context or a file is refused rather than sent without them.
    #[error(
        "This session’s instructions couldn’t be read, so the message was not sent. Try again."
    )]
    ContextUnavailable,
    /// A project workspace queues a prompt only under a confirmed worker grant.
    #[error("Access to this project worker could not be confirmed, so the message was not queued.")]
    QueueAccessUnconfirmed,
    #[error(transparent)]
    Adapter(#[from] AdapterError),
    #[error(transparent)]
    Recovery(#[from] DegradedRecoveryError),
    /// The segment store refused a write the send needs.
    #[error(transparent)]
    Store(#[from] SeamError),
}

impl SendError {
    /// Whether a message that failed to send certainly never reached the agent, so
    /// sending it again cannot deliver it twice. Any other failure leaves that
    /// unknown.
    pub fn never_delivered(&self) -> bool {
        match self {
            Self::Restarting
            | Self::QueuedMessageGone
            | Self::SendNowStale
            | Self::NotRunning(_)
            | Self::SteerUnsupported(_)
            | Self::NoActiveTurn(_)
            | Self::CommandNotSteerable
            | Self::HandoffTooLarge(_)
            | Self::ReferenceNotHeld
            | Self::NotIdle
            | Self::ReferenceNotShared
            | Self::ContextUnavailable
            | Self::QueueAccessUnconfirmed => true,
            Self::Adapter(error) => matches!(
                error,
                AdapterError::DeliveryRejected(_)
                    | AdapterError::NotSpawned(_)
                    | AdapterError::StdinFull(_)
                    | AdapterError::NoActiveTurn(_)
                    | AdapterError::Unsupported(_)
                    | AdapterError::ProjectDirMissing(_)
                    | AdapterError::NativeSessionArchived(_)
            ),
            Self::Recovery(_) | Self::Store(_) => false,
        }
    }

    /// The plan-mode follow-up send answers the adapter's handler, whose seam
    /// speaks `AdapterError`: an adapter failure passes through unchanged and
    /// any other refusal reaches it as its text.
    pub(crate) fn into_adapter_error(self) -> AdapterError {
        match self {
            Self::Adapter(error) => error,
            other => AdapterError::Message(other.to_string()),
        }
    }
}

/// Error surfaced by `trust_workspace` (its message crosses the wire).
#[derive(Debug, thiserror::Error)]
pub enum TrustWorkspaceError {
    #[error("Session {0} not found")]
    ChatNotFound(String),
    #[error("Project {0} not found")]
    ProjectNotFound(String),
    #[error(transparent)]
    Write(#[from] SeamError),
}

impl HttpStatus for TrustWorkspaceError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::ChatNotFound(_) | Self::ProjectNotFound(_) => StatusKind::NotFound,
            Self::Write(_) => StatusKind::Internal,
        }
    }
}

/// Error surfaced by `fork_to_worktree` (the create step is fallible, the enable step
/// too). A dirty tree is a 409; the rest take their own step's status.
#[derive(Debug, thiserror::Error)]
pub enum ForkError {
    #[error(transparent)]
    Lifecycle(#[from] LifecycleError),
    #[error(transparent)]
    Config(#[from] ConfigError),
}

impl HttpStatus for ForkError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::Lifecycle(err) => err.status_kind(),
            Self::Config(err) => err.status_kind(),
        }
    }
}

/// Error surfaced by `discard_chat`.
#[derive(Debug, thiserror::Error)]
pub enum DiscardError {
    #[error(transparent)]
    NotFound(#[from] NotFound),
    /// The scratch directory could not be removed, so the row was kept and a
    /// retry stays possible.
    #[error(transparent)]
    ScratchDir(#[from] SeamError),
    /// The chat's session did not stop, so its state and row were kept.
    #[error("The session did not stop, so it was not discarded. Try again. ({0})")]
    SessionWouldNotStop(#[source] AdapterError),
}

impl HttpStatus for DiscardError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::NotFound(_) => StatusKind::NotFound,
            Self::ScratchDir(_) => StatusKind::Internal,
            Self::SessionWouldNotStop(_) => StatusKind::Conflict,
        }
    }
}

/// Error surfaced by `try_archive_chat`. Nothing was archived, and the
/// session keeps its handle so a retry or a worktree delete still sees it.
#[derive(Debug, thiserror::Error)]
pub enum ArchiveError {
    #[error("The session changed. It wasn’t archived.")]
    Changed,
    #[error("The session isn’t idle ({0}). It wasn’t archived.")]
    Busy(&'static str),
    #[error("The side chat isn’t idle ({0}). The session wasn’t archived.")]
    SideChatBusy(&'static str),
    #[error("{0} It wasn’t archived.")]
    Kept(&'static str),
    #[error("Mainframe couldn’t check that the session is idle, so it wasn’t archived.")]
    Unchecked(#[source] mainframe_types::seam_error::SeamError),
    /// Its background tasks were already stopped, and stay stopped.
    #[error(
        "The session did not stop, so nothing was archived. Its background work was stopped. Try again. ({source})"
    )]
    SessionWouldNotStop {
        chat_id: String,
        #[source]
        source: mainframe_adapter_api::AdapterError,
    },
}

impl HttpStatus for ArchiveError {
    fn status_kind(&self) -> StatusKind {
        StatusKind::Conflict
    }
}

/// Error surfaced by `rename_chat`. Nothing was stored.
#[derive(Debug, thiserror::Error)]
pub enum RenameError {
    /// Empty once trimmed and its whitespace collapsed.
    #[error("Title is required")]
    Blank,
    #[error(transparent)]
    NotFound(#[from] NotFound),
    #[error(transparent)]
    Storage(#[from] SeamError),
}

impl HttpStatus for RenameError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::Blank => StatusKind::BadRequest,
            Self::NotFound(_) => StatusKind::NotFound,
            Self::Storage(_) => StatusKind::Internal,
        }
    }
}

/// Error surfaced by `delete_chat`. The chat was not deleted, so a retry can
/// still delete it.
#[derive(Debug, thiserror::Error)]
pub enum DeleteError {
    /// A side chat belongs to its parent, which discards it.
    #[error("a side chat cannot be deleted on its own")]
    SideChat,
    /// Its background tasks were stopped, and stay stopped.
    #[error(
        "The session did not stop, so it was not deleted. Its background work was stopped. Try again. ({source})"
    )]
    SessionWouldNotStop {
        chat_id: String,
        #[source]
        source: mainframe_adapter_api::AdapterError,
    },
    #[error(transparent)]
    Storage(#[from] SeamError),
}

impl HttpStatus for DeleteError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::SideChat => StatusKind::BadRequest,
            Self::SessionWouldNotStop { .. } => StatusKind::Conflict,
            Self::Storage(_) => StatusKind::Internal,
        }
    }
}

/// Error surfaced by `remove_project`.
#[derive(Debug, thiserror::Error)]
pub enum RemoveProjectError {
    /// Removing the hidden scratch project would cascade-delete every
    /// non-project chat's row.
    #[error("cannot remove the hidden scratch project")]
    ScratchProject,
    /// Nothing was removed; chats stopped before it stay stopped.
    #[error(
        "One of its sessions did not stop, so the project was not removed. Try again. ({source})"
    )]
    SessionWouldNotStop {
        chat_id: String,
        #[source]
        source: mainframe_adapter_api::AdapterError,
    },
    #[error(transparent)]
    Store(#[from] SeamError),
}

impl HttpStatus for RemoveProjectError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::ScratchProject => StatusKind::BadRequest,
            Self::SessionWouldNotStop { .. } => StatusKind::Conflict,
            Self::Store(_) => StatusKind::Internal,
        }
    }
}
