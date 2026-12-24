//! Handoffs a Home's coordinator proposes to one of its project's private
//! specialists. A proposal only waits for the member's decision in Home.

use crate::errors::{PortError, ToolError};
use mainframe_types::BoxFuture;

/// What `handoff_propose` records. The Home comes from the caller's
/// credential, never from the model.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HandoffRequest {
    pub home_chat_id: String,
    pub specialist: String,
    /// The worker it lives on, by the name the user's app gives it. Unset
    /// means this worker first, then the only match elsewhere.
    pub worker: Option<String>,
    pub question: String,
}

/// The recorded proposal, as the tool reports it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProposedHandoff {
    pub id: String,
    pub specialist: String,
    /// The name of the other worker it lives on.
    pub worker: Option<String>,
}

/// A refused proposal is [`PortError::Public`], so the model can tell the member.
pub trait HandoffProposals: Send + Sync {
    /// Whether `chat_id` is a project's current Home, the only place
    /// `handoff_propose` is offered.
    fn is_home(&self, chat_id: &str) -> BoxFuture<'_, Result<bool, PortError>>;

    fn propose(&self, request: HandoffRequest)
    -> BoxFuture<'_, Result<ProposedHandoff, PortError>>;
}

/// The service's default until the daemon attaches its store.
pub(crate) struct NoHandoffs;

impl HandoffProposals for NoHandoffs {
    fn is_home(&self, _chat_id: &str) -> BoxFuture<'_, Result<bool, PortError>> {
        Box::pin(async { Ok(false) })
    }

    fn propose(&self, _: HandoffRequest) -> BoxFuture<'_, Result<ProposedHandoff, PortError>> {
        Box::pin(async {
            Err(PortError::Public(ToolError::invalid(
                "Handoffs are unavailable here.",
            )))
        })
    }
}
