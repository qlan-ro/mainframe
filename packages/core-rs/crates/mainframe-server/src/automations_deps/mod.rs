//! Production port impls for the automations engine — the
//! `DaemonChatDeps` inversion applied to `mainframe-automations`: the engine
//! crate defines the traits, this module implements them over the live
//! ChatManager / PushService / broadcast bus, and `build_automations_engine`
//! assembles the engine at daemon boot (mirrors `build_chat_manager`).

mod agent;
mod bridges;
mod chat_port;

use mainframe_automations::ports::projects::ProjectRootError;
use std::sync::Arc;

use mainframe_automations::credentials::CredentialStore;
use mainframe_automations::ports::{ProjectRegistry, SystemClock};
use mainframe_automations::{AutomationsConfig, AutomationsEngine, AutomationsPorts};
use mainframe_chat::chat_manager::ChatManager;
use mainframe_services::push::PushService;
use mainframe_types::BoxFuture;
use mainframe_types::events::DaemonEvent;
use tokio::sync::broadcast;

use crate::ctx::GitFactory;
use crate::db::Db;
use crate::own_files::OwnFiles;

pub use agent::DaemonAgentPort;
pub(crate) use bridges::broadcast_and_push;
pub use bridges::{DaemonEventSink, DaemonEventSource, DaemonNotifier};
pub use chat_port::{AgentChatPort, ChatManagerPort};

/// `ActionCtx::project_root` resolution: the automation's own project when set,
/// else the workspace's first project, else the daemon cwd.
pub struct DbProjectRegistry {
    db: Db,
}

impl DbProjectRegistry {
    pub fn new(db: Db) -> Self {
        Self { db }
    }
}

impl ProjectRegistry for DbProjectRegistry {
    fn resolve_project_root<'a>(
        &'a self,
        project_id: Option<&'a str>,
    ) -> BoxFuture<'a, Result<String, ProjectRootError>> {
        let id = project_id.map(str::to_string);
        Box::pin(async move {
            self.db
                .call(move |d| {
                    if let Some(id) = &id {
                        return Ok(d.projects.get(id)?.map(|project| project.path));
                    }
                    Ok(d.projects.list()?.into_iter().next().map(|p| p.path))
                })
                .await
                .map_err(|err| ProjectRootError(format!("project lookup failed: {err}")))?
                .ok_or_else(|| ProjectRootError("automation project not found".to_string()))
        })
    }

    fn chat_worktree<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<String>, ProjectRootError>> {
        let id = chat_id.to_string();
        Box::pin(async move {
            self.db
                .call(move |d| Ok(d.chats.get(&id)?.and_then(|chat| chat.worktree_path)))
                .await
                .map_err(|err| ProjectRootError(format!("chat lookup failed: {err}")))
        })
    }
}

/// Assemble the production engine from the daemon's live collaborators.
/// Called once at boot, after `build_chat_manager`. A construction failure
/// (unusable database) logs and returns `None` — the daemon serves
/// everything else and the automation routes answer 503.
pub async fn build_automations_engine(
    db: Db,
    chats: Arc<ChatManager>,
    broadcast: broadcast::Sender<DaemonEvent>,
    push: Arc<PushService>,
    git: GitFactory,
    credentials: Arc<dyn CredentialStore>,
    own_files: OwnFiles,
) -> Option<Arc<AutomationsEngine>> {
    let db_path = db
        .call(|db| db.file_path())
        .await
        .map_err(|error| tracing::error!(%error, "automation database unavailable"))
        .ok()?;
    let chat_port = Arc::new(ChatManagerPort::new(chats));
    let agent = Arc::new(DaemonAgentPort::new(
        chat_port,
        broadcast.clone(),
        db.clone(),
        git,
    ));
    let ports = AutomationsPorts {
        agent,
        notifier: Arc::new(DaemonNotifier::new(broadcast.clone(), push)),
        events: Arc::new(DaemonEventSink::new(broadcast.clone())),
        projects: Arc::new(DbProjectRegistry::new(db)),
        files: Arc::new(own_files),
        clock: Arc::new(SystemClock),
        event_source: Some(DaemonEventSource::spawn(broadcast.subscribe())),
        registry: None,
    };
    let config = AutomationsConfig {
        db_path,
        credentials,
    };
    match AutomationsEngine::new(config, ports).await {
        Ok(engine) => Some(engine),
        Err(err) => {
            tracing::error!(
                error = %err,
                "failed to build the automations engine — continuing without automations"
            );
            None
        }
    }
}

#[cfg(test)]
#[path = "../automations_deps_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "project_root_tests.rs"]
mod project_root_tests;
