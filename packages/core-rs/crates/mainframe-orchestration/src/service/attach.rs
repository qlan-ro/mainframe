//! The parts of the daemon a service works without until they are attached.

use std::sync::Arc;

use super::OrchestrationService;
use crate::ports::{CredentialUse, HandoffProposals, MoveRequests};

impl OrchestrationService {
    /// Lets a project's Home propose handoffs through `handoffs`.
    #[must_use]
    pub fn with_handoffs(mut self, handoffs: Arc<dyn HandoffProposals>) -> Self {
        self.handoffs = handoffs;
        self
    }

    /// Lets agents suggest moving their chat through `requests`.
    #[must_use]
    pub fn with_move_requests(mut self, requests: Arc<dyn MoveRequests>) -> Self {
        self.move_requests = requests;
        self
    }

    /// Lets agents make requests with credentials the user stored.
    #[must_use]
    pub fn with_stored_credentials(mut self, stored: Arc<dyn CredentialUse>) -> Self {
        self.stored_credentials = stored;
        self
    }
}
