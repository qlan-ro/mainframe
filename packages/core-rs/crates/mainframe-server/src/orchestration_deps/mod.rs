//! Wires the orchestration MCP server (`mainframe-orchestration`) to the
//! daemon: the `OrchestrationPort` over `ChatManager`, the DB, git, and the
//! event broadcast, plus the hooks the chat layer calls on every spawn and
//! teardown.

use std::sync::{Arc, Weak};

use mainframe_adapter_api::{AdapterRegistry, BoxFuture};
use mainframe_chat::chat_manager::ChatManager;
use mainframe_chat::orchestration_hooks::OrchestrationHooks;
use mainframe_orchestration::OrchestrationService;
use mainframe_runtime::ResolvedPath;
use mainframe_types::computer::ComputerQuestion;
use mainframe_types::events::DaemonEvent;
use mainframe_types::orchestration::{AgentOutboxEntry, OrchestrationMcpLaunch};
use tokio::sync::broadcast;

use crate::credentials::CredentialService;
use crate::db::Db;
use crate::own_files::OwnFiles;
use mainframe_services::attachment::AttachmentStore;

mod automations;
mod chat_port;
mod credential_use;
mod draft_capture;
mod finished_sessions;
mod handoffs;
mod launch;
mod move_requests;
mod preview_store;
pub(crate) mod push;
mod session_files;
mod task_store;
mod workspace;

#[cfg(test)]
#[path = "../orchestration_deps_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "../orchestration_handoff_support.rs"]
mod support;

#[cfg(test)]
#[path = "../orchestration_handoff_tests.rs"]
mod handoff_tests;

#[cfg(test)]
#[path = "../orchestration_report_tests.rs"]
mod report_tests;

#[cfg(test)]
#[path = "../orchestration_effort_tests.rs"]
mod effort_tests;

#[cfg(test)]
#[path = "../orchestration_interrupt_tests.rs"]
mod interrupt_tests;

#[cfg(test)]
#[path = "../orchestration_claude_child_tests.rs"]
mod claude_child_tests;

pub(crate) use automations::DECIDING;
pub use automations::EngineAutomations;
pub use chat_port::DaemonOrchestrationPort;
pub use credential_use::DaemonCredentialUse;
pub use draft_capture::DbDraftCapture;
pub(crate) use finished_sessions::FinishedSessions;
pub use handoffs::DbHandoffs;
pub use move_requests::DbMoveRequests;
pub use preview_store::DbPreviewStore;
pub use session_files::StoredSessionFiles;
pub use task_store::DbTaskStore;
pub(crate) use workspace::branch_name_ok;

/// What the service needs besides the chats and their events.
pub struct OrchestrationParts<'a> {
    pub version: &'a str,
    pub daemon_port: u16,
    pub own_files: OwnFiles,
    pub attachments: Arc<AttachmentStore>,
    pub resolved_path: ResolvedPath,
    /// Absent in a test without a credential store.
    pub credentials: Option<Arc<CredentialService>>,
}

/// Builds the service and attaches its hooks to the chat manager, so every
/// spawn from here on carries a credential. The caller keeps the returned
/// `Arc` (on `AppCtx`) and starts its event loop.
pub fn build_orchestration(
    chats: Arc<ChatManager>,
    db: Db,
    adapters: Arc<AdapterRegistry>,
    broadcast: broadcast::Sender<DaemonEvent>,
    parts: OrchestrationParts<'_>,
) -> Arc<OrchestrationService> {
    let tasks = Arc::new(DbTaskStore::new(db.clone()));
    let previews = Arc::new(DbPreviewStore::new(db.clone()));
    let files = StoredSessionFiles::new(db.clone(), parts.own_files.clone(), parts.attachments);
    let drafts = Arc::new(DbDraftCapture::new(db.clone(), parts.own_files));
    let handoffs = Arc::new(DbHandoffs::new(Arc::clone(&chats), db.clone()));
    let moves = Arc::new(DbMoveRequests::new(Arc::clone(&chats), db.clone()));
    let finished = FinishedSessions::new(Arc::clone(&chats), db.clone(), parts.resolved_path);
    let port = Arc::new(DaemonOrchestrationPort::new(
        Arc::clone(&chats),
        db,
        adapters,
        broadcast,
    ));
    let (version, daemon_port) = (parts.version, parts.daemon_port);
    let mut service =
        OrchestrationService::new(port, tasks, previews, drafts, version, daemon_port)
            .with_handoffs(handoffs)
            .with_move_requests(moves)
            .with_session_files(Arc::new(files))
            .with_session_archive(Arc::new(finished));
    if let Some(credentials) = parts.credentials {
        credential_use::show_waiting(&chats, &credentials);
        service = service.with_stored_credentials(Arc::new(DaemonCredentialUse::new(credentials)));
    }
    let service = Arc::new(service);
    chats.set_orchestration_hooks(Arc::new(ChatOrchestrationHooks {
        service: Arc::downgrade(&service),
    }));
    service
}

/// The chat layer's handle on the service. Weak, because the service's port
/// already holds the chat manager; a strong edge back would be a cycle.
struct ChatOrchestrationHooks {
    service: Weak<OrchestrationService>,
}

impl OrchestrationHooks for ChatOrchestrationHooks {
    fn issue_credential<'a>(
        &'a self,
        chat_id: &'a str,
        session_id: &'a str,
    ) -> BoxFuture<'a, Option<OrchestrationMcpLaunch>> {
        Box::pin(async move {
            let service = self.service.upgrade()?;
            Some(service.issue_launch(chat_id, session_id).await)
        })
    }

    fn revoke_credential(&self, chat_id: &str) {
        if let Some(service) = self.service.upgrade() {
            service.revoke(chat_id);
        }
    }

    fn on_session_exit(&self, session_id: &str) {
        if let Some(service) = self.service.upgrade() {
            service.revoke_session(session_id);
        }
    }

    fn on_person_message(&self, chat_id: &str) {
        if let Some(service) = self.service.upgrade() {
            service.person_spoke(chat_id);
        }
    }

    fn on_chat_stopping<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            if let Some(service) = self.service.upgrade() {
                service.cascade_stop(chat_id, None).await;
            }
        })
    }

    fn reserve_idle_close<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Option<Box<dyn Send>>> {
        Box::pin(async move {
            match self.service.upgrade() {
                Some(service) => service.reserve_idle_close(chat_id).await,
                None => Some(Box::new(()) as Box<dyn Send>),
            }
        })
    }

    fn agent_outbox(&self, chat_id: &str) -> Vec<AgentOutboxEntry> {
        self.service
            .upgrade()
            .map(|service| service.agent_outbox(chat_id))
            .unwrap_or_default()
    }

    fn computer_waiting(&self, chat_id: &str) -> Option<ComputerQuestion> {
        self.service.upgrade()?.computer()?.question(chat_id)
    }
}
