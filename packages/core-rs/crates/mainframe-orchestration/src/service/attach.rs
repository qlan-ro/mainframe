//! The parts of the daemon a service works without until they are attached.

use std::sync::Arc;

use super::OrchestrationService;
use crate::ports::{
    AssistantAutomations, CredentialUse, HandoffProposals, MoveRequests, SessionArchive,
    SessionFiles,
};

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

    /// Lets an assistant show pictures and code from the sessions it started.
    #[must_use]
    pub fn with_session_files(mut self, files: Arc<dyn SessionFiles>) -> Self {
        self.session_files = files;
        self
    }

    /// Lets bots archive finished sessions, and a message bring an archived one back.
    #[must_use]
    pub fn with_session_archive(mut self, archive: Arc<dyn SessionArchive>) -> Self {
        self.archive = archive;
        self
    }

    /// Lets agents make requests with credentials the user stored.
    #[must_use]
    pub fn with_stored_credentials(mut self, stored: Arc<dyn CredentialUse>) -> Self {
        self.stored_credentials = stored;
        self
    }

    /// Lets assistants work with automations, whose engine starts after this service.
    pub fn attach_automations(&self, automations: Arc<dyn AssistantAutomations>) {
        if self.automations.set(automations).is_err() {
            tracing::error!("automations were attached twice");
        }
    }
}
