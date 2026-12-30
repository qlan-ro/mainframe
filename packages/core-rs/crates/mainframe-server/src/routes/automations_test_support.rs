//! Shared harness for the automation route tests: a real `AutomationsEngine`
//! over a tempdir (fake agent/notifier ports, broadcast-backed sink) behind
//! the mounted app.

use std::sync::Arc;

use mainframe_automations::credentials::{CredentialStore, FileCredentialStore};
use mainframe_automations::ports::{Notifier, SystemClock};
use mainframe_automations::testkit::{FakeAgentPort, FakeNotifier};
use mainframe_automations::{AutomationsConfig, AutomationsEngine, AutomationsPorts};
use serde_json::{Value, json};
use tempfile::TempDir;

use crate::automations_deps::{DaemonEventSink, DbProjectRegistry};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::RouteClient;

pub(crate) struct AutomationsHarness {
    pub client: RouteClient,
    pub engine: Arc<AutomationsEngine>,
    pub _dir: TempDir,
}

/// An `AppCtx::test_ctx` whose `automations` is a live fake-backed engine.
/// Events flow into `ctx.core.broadcast` via the production `DaemonEventSink`.
pub(crate) async fn automations_ctx() -> AutomationsHarness {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("automation-credentials.json");
    automations_over(Arc::new(FileCredentialStore::load(file).await), dir).await
}

/// The same harness over a credential store the test controls.
pub(crate) async fn automations_over(
    credentials: Arc<dyn CredentialStore>,
    dir: TempDir,
) -> AutomationsHarness {
    automations_telling(Arc::new(FakeNotifier::default()), credentials, dir).await
}

/// The same harness over a notifier the test listens to.
pub(crate) async fn automations_telling(
    notifier: Arc<dyn Notifier>,
    credentials: Arc<dyn CredentialStore>,
    dir: TempDir,
) -> AutomationsHarness {
    let base = AppCtx::test_ctx();
    let engine = AutomationsEngine::new(
        AutomationsConfig {
            db_path: dir.path().join("automations.db"),
            credentials,
        },
        AutomationsPorts {
            agent: Arc::new(FakeAgentPort::failing_start("no agent in route tests")),
            notifier,
            events: Arc::new(DaemonEventSink::new(base.core.broadcast.clone())),
            projects: Arc::new(DbProjectRegistry::new(base.core.db.clone())),
            files: Arc::new(base.core.own_files.clone()),
            clock: Arc::new(SystemClock),
            event_source: None,
            registry: None,
        },
    )
    .await
    .unwrap();

    let mut ctx = base;
    Arc::get_mut(&mut ctx).unwrap().services.automations = Some(engine.clone());
    AutomationsHarness {
        client: RouteClient::start(ctx).await,
        engine,
        _dir: dir,
    }
}

/// A global automation with one notify step.
pub(crate) fn notify_body(name: &str, triggers: Value) -> Value {
    let step = json!({ "id": "n1", "kind": "notify", "message": ["done"] });
    json!({
        "name": name,
        "scope": "global",
        "definition": { "triggers": triggers, "steps": [step] }
    })
}

impl AutomationsHarness {
    pub(crate) async fn create(&self, body: Value) -> String {
        let created = self.client.data("POST /api/automations", body).await;
        created["id"].as_str().unwrap().to_string()
    }

    pub(crate) async fn runs(&self, automation_id: &str) -> Value {
        let runs = format!("GET /api/automations/{automation_id}/runs");
        self.client.data(&runs, "").await
    }
}
