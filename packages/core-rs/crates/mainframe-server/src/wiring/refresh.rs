use crate::Db;
use mainframe_adapter_api::{
    BoxFuture, RefreshDeps, RunResult, Runner,
    resolve_executable::{ResolvedExecutable, ResolverDeps, resolve_adapter_executable},
};
use mainframe_types::adapter::model_endpoint;
use mainframe_types::events::DaemonEvent;
use std::time::Duration;
use tokio::sync::broadcast;
pub(crate) struct DaemonRefreshDeps {
    pub(crate) db: Db,
    pub(crate) broadcast: broadcast::Sender<DaemonEvent>,
    pub(crate) resolved_path: mainframe_runtime::ResolvedPath,
}

impl Runner for DaemonRefreshDeps {
    fn run(&self, cmd: String, args: Vec<String>, timeout: Duration) -> BoxFuture<'_, RunResult> {
        self.resolved_path.run(cmd, args, timeout)
    }
}

impl RefreshDeps for DaemonRefreshDeps {
    fn resolve_executable(&self, adapter_id: String) -> BoxFuture<'_, ResolvedExecutable> {
        let db = self.db.clone();
        let resolved_path = self.resolved_path.clone();
        Box::pin(async move { resolve(&db, &resolved_path, &adapter_id).await })
    }

    fn emit_event(&self, event: DaemonEvent) {
        if let DaemonEvent::AdapterModelsUpdated {
            adapter_id, models, ..
        } = &event
            && models
                .iter()
                .any(|m| model_endpoint(&m.id) == Some("cliproxy"))
        {
            remember_cliproxy(self.db.clone(), format!("{adapter_id}.cliproxyEverRan"));
        }
        let _ = self.broadcast.send(event);
    }
}

/// Settings show the part about CLIProxyAPI from its first run on, also after it stopped.
fn remember_cliproxy(db: Db, key: String) {
    tokio::spawn(async move {
        let saved = db.call(move |db| db.settings.set("provider", &key, "true"));
        if let Err(error) = saved.await {
            tracing::warn!(%error, "remembering that CLIProxyAPI ran failed");
        }
    });
}

pub(crate) async fn resolve_adapter_path(
    db: &Db,
    resolved_path: &mainframe_runtime::ResolvedPath,
    adapter_id: &str,
) -> Option<String> {
    let resolved = resolve(db, resolved_path, adapter_id).await;
    resolved.valid.then_some(resolved.path)
}

async fn resolve(
    db: &Db,
    resolved_path: &mainframe_runtime::ResolvedPath,
    adapter_id: &str,
) -> ResolvedExecutable {
    resolve_adapter_executable(
        adapter_id,
        &ResolverDeps {
            settings: db,
            run: resolved_path,
            path: resolved_path,
        },
    )
    .await
}
