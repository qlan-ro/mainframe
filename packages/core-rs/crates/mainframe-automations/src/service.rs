//! `AutomationsEngine` — the Arc-shared facade: construction, the
//! route-facing surface and `stop()`; boot reconcile / sweep arming /
//! event-source subscription live in `start()`.

use mainframe_types::sync::LockExt as _;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex as StdMutex};

use serde_json::{Map, Value};
use tokio::task::JoinHandle;

use crate::actions::{ActionCatalogEntry, ActionRegistry};
use crate::credentials::{
    CredentialError, CredentialKind, CredentialStore, Credentials, RefreshingCredentialStore,
};
use crate::domain::{
    AutomationCreateInput, AutomationDefinition, ValidationError, ValidationLevel, validate_save,
};
use crate::engine::{AgentVerb, Interpreter};
use crate::error::StoreError;
use crate::interactions::{InteractionError, InteractionService};
use crate::ports::{
    AgentPort, Clock, EventSink, EventSource, FileGuard, Notifier, ProjectRegistry,
};
use crate::store::{
    AutomationStore, InteractionRecord, InteractionStore, RunStore, WebhookStateStore,
};
use crate::triggers::{
    ScheduleSweeper, TriggerRouter, WebhookDecision, WebhookHeaders, WebhookProcessor,
};

mod build;
pub(crate) mod news;
mod registration;
mod reports;
mod runs;
mod sign_in;
mod start;
mod step_tokens;
mod summary;
mod verb_ports;

pub use registration::WebhookState;
pub use reports::FinishedRun;
pub use start::StartError;
pub use summary::AutomationSummary;

#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    /// Schema/scope validation failures — plain-language, per-step.
    #[error("{}", summary::join_validation(errors))]
    Validation { errors: Vec<ValidationError> },
    #[error(transparent)]
    Store(#[from] StoreError),
    #[error(transparent)]
    Credential(#[from] CredentialError),
    #[error("Could not remove the automation’s sessions. Try deleting the automation again.")]
    ChatCleanup,
    #[error("A new run started during deletion. Try deleting the automation again.")]
    NewRun,
}

pub struct AutomationsConfig {
    /// `<dataDir>/mainframe.db`.
    pub db_path: PathBuf,
    /// Built by the caller — production boots via
    /// `credentials::build_credential_store`; tests build a bare
    /// `FileCredentialStore` over a tempdir so they never touch a real
    /// keychain.
    pub credentials: Arc<dyn CredentialStore>,
}

pub struct AutomationsPorts {
    pub agent: Arc<dyn AgentPort>,
    pub notifier: Arc<dyn Notifier>,
    pub events: Arc<dyn EventSink>,
    pub projects: Arc<dyn ProjectRegistry>,
    pub files: Arc<dyn FileGuard>,
    pub clock: Arc<dyn Clock>,
    /// Subscribed by `start()`; `None` disables event triggers.
    pub event_source: Option<Arc<dyn EventSource>>,
    /// Test seam: a pre-built action registry. `None` → the launch
    /// catalog (`register_all_actions`). Production always passes `None`; the
    /// conformance suite injects recording fakes so a run never touches real
    /// GitHub/Notion HTTP or the user's home directory.
    pub registry: Option<Arc<ActionRegistry>>,
}

pub struct AutomationsEngine {
    automations: AutomationStore,
    runs: RunStore,
    interactions: InteractionStore,
    interaction_service: InteractionService,
    interpreter: Arc<Interpreter>,
    registry: Arc<ActionRegistry>,
    credentials: Arc<dyn CredentialStore>,
    refreshing: Arc<RefreshingCredentialStore>,
    /// Held while a hook gets its secret, so two callers cannot make two.
    arming: tokio::sync::Mutex<()>,
    unsaved_sign_in: sign_in::UnsavedSignIn,
    webhooks: WebhookProcessor,
    /// The durable half of webhook state (the sample index is memory).
    webhook_deliveries: WebhookStateStore,
    /// Armed by `start()` — the 30 s derived-state schedule driver.
    sweeper: Arc<ScheduleSweeper>,
    /// Subscribed by `start()` when an `event_source` is present.
    router: Arc<TriggerRouter>,
    event_source: Option<Arc<dyn EventSource>>,
    /// `start()` re-attaches watches via `resume_run_watches`.
    agent_verb: Arc<AgentVerb>,
    clock: Arc<dyn Clock>,
    /// Long-lived background tasks (`start()` arms the sweep + event loop;
    /// `stop()` aborts them).
    tasks: StdMutex<Vec<JoinHandle<()>>>,
    /// One-shot latch so a second `start()` is a typed error, not a
    /// double-armed sweep / duplicate reconcile.
    started: AtomicBool,
}

impl AutomationsEngine {
    pub async fn new(
        config: AutomationsConfig,
        ports: AutomationsPorts,
    ) -> Result<Arc<Self>, StoreError> {
        build::build(config, ports).await
    }

    /// Ordered-shutdown hook: drops the background tasks `start()` armed. Safe
    /// before `start()` and safe to call twice.
    pub fn stop(&self) {
        let tasks: Vec<JoinHandle<()>> = {
            let mut guard = self.tasks.lock_recover();
            guard.drain(..).collect()
        };
        for task in tasks {
            task.abort();
        }
    }

    pub async fn list(&self) -> Result<Vec<AutomationSummary>, EngineError> {
        let records = self.automations.list().await?;
        let mut summaries = Vec::with_capacity(records.len());
        for record in records {
            summaries.push(self.summary(&record).await?);
        }
        Ok(summaries)
    }

    pub async fn get(&self, id: &str) -> Result<Option<AutomationSummary>, EngineError> {
        let record = self.automations.get(id).await?;
        match record {
            Some(row) => Ok(Some(self.summary(&row).await?)),
            None => Ok(None),
        }
    }

    pub async fn create(
        &self,
        mut input: AutomationCreateInput,
    ) -> Result<AutomationSummary, EngineError> {
        registration::strip(&mut input.definition);
        validated(&input, None)?;
        self.check_dates(&input.definition, None)?;
        let record = self.automations.create(input).await?;
        self.summary(&record).await
    }

    pub async fn update(
        &self,
        id: &str,
        mut input: AutomationCreateInput,
    ) -> Result<AutomationSummary, EngineError> {
        registration::strip(&mut input.definition);
        let saved = self.automations.get(id).await?;
        let saved = saved.ok_or_else(|| StoreError::NotFound {
            kind: "automation",
            id: id.to_string(),
        })?;
        validated(&input, Some(&saved.definition))?;
        self.check_dates(&input.definition, Some(&saved.definition))?;
        let record = self.automations.update(id, input).await?;
        self.forget_step_tokens(&saved.definition).await;
        self.summary(&record).await
    }

    /// Disabling disarms triggers (derived state: the sweep/router skip
    /// disabled rows); manual runs stay allowed.
    pub async fn set_enabled(
        &self,
        id: &str,
        enabled: bool,
    ) -> Result<AutomationSummary, EngineError> {
        let record = self.automations.set_enabled(id, enabled).await?;
        self.summary(&record).await
    }

    // ── interactions / actions / credentials / webhooks ─────────────────────

    pub async fn list_pending_interactions(&self) -> Result<Vec<InteractionRecord>, EngineError> {
        Ok(self.interactions.list_pending().await?)
    }

    pub async fn respond(
        &self,
        interaction_id: &str,
        payload: Map<String, Value>,
    ) -> Result<(), InteractionError> {
        self.interaction_service
            .respond(interaction_id, payload)
            .await
    }

    pub async fn action_catalog(&self) -> Vec<ActionCatalogEntry> {
        self.registry.wire_catalog().await
    }

    pub async fn credential_labels(&self) -> Vec<String> {
        self.credentials.labels().await
    }

    pub async fn credential_kind(
        &self,
        label: &str,
    ) -> Result<Option<CredentialKind>, CredentialError> {
        let creds = self.credentials.get(label).await?;
        Ok(creds.map(|creds| creds.kind))
    }

    pub async fn set_credential(&self, label: &str, token: String) -> Result<(), CredentialError> {
        self.credentials.set(label, Credentials::token(token)).await
    }

    /// The store actions read, for the GitHub port adapter: a second one would
    /// miss tokens connected after startup and could refresh one twice.
    pub fn credentials(&self) -> Arc<RefreshingCredentialStore> {
        self.refreshing.clone()
    }

    pub async fn delete_credential(&self, label: &str) -> Result<(), CredentialError> {
        self.credentials.delete(label).await
    }

    pub async fn process_webhook(
        &self,
        hook_id: &str,
        headers: &WebhookHeaders,
        raw_body: &[u8],
    ) -> WebhookDecision {
        let now_ms = self.clock.now().timestamp_millis();
        self.webhooks
            .process(hook_id, headers, raw_body, now_ms)
            .await
    }

    /// Provisions the hook's signing secret and reports its delivery
    /// state. `None` when the automation or the webhook trigger is gone.
    pub async fn arm_webhook(
        &self,
        automation_id: &str,
        trigger_id: &str,
    ) -> Result<Option<WebhookState>, EngineError> {
        registration::arm(self, automation_id, trigger_id).await
    }

    /// The registration state of an already-armed hook, for embedding on
    /// read. `None` for a hook nobody has registered.
    pub async fn webhook_state(&self, hook_id: &str) -> Result<Option<WebhookState>, EngineError> {
        registration::read(self, hook_id).await
    }
}

fn validated(
    input: &AutomationCreateInput,
    saved: Option<&AutomationDefinition>,
) -> Result<(), EngineError> {
    let errors: Vec<_> = validate_save(&input.definition, saved)
        .into_iter()
        .filter(|e| e.level == ValidationLevel::Error)
        .collect();
    if errors.is_empty() {
        Ok(())
    } else {
        Err(EngineError::Validation { errors })
    }
}

#[cfg(test)]
mod credentials_accessor_tests;
#[cfg(test)]
mod delete_tests;
#[cfg(test)]
mod news_tests;
#[cfg(test)]
mod registration_tests;
#[cfg(test)]
mod schedule_tests;
#[cfg(test)]
mod service_tests;
#[cfg(test)]
mod step_tokens_tests;

#[cfg(feature = "testkit")]
impl AutomationsEngine {
    pub async fn wait_for_agent_watcher(&self, chat_id: &str) -> Result<(), &'static str> {
        self.agent_verb.wait_for_watcher(chat_id).await
    }
}
