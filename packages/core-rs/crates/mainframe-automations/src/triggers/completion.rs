//! The chaining hook: a `succeeded|failed` finalize emits
//! `automation.completed` and feeds the router directly, so the EventSource
//! port stays app-events-only.

use std::sync::{Arc, OnceLock};

use mainframe_types::BoxFuture;

use crate::engine::RunFinalizedHook;
use crate::ports::{AutomationEvent, CompletedStatus, CuratedEvent, EventSink, Notifier};
use crate::store::{AutomationStore, RunRecord, RunStatus};
use crate::tokens::TokenValue;

use super::failure_notice::failure_notice;
use super::router::TriggerRouter;

/// Late-bound router (AgentVerb::bind_advancer precedent) — the interpreter
/// that owns this hook is itself a dependency of the router's firer.
pub struct CompletionEmitter {
    automations: AutomationStore,
    events: Arc<dyn EventSink>,
    notifier: Arc<dyn Notifier>,
    router: OnceLock<Arc<TriggerRouter>>,
}

impl CompletionEmitter {
    pub fn new(
        automations: AutomationStore,
        events: Arc<dyn EventSink>,
        notifier: Arc<dyn Notifier>,
    ) -> Arc<Self> {
        Arc::new(Self {
            automations,
            events,
            notifier,
            router: OnceLock::new(),
        })
    }

    pub(crate) fn bind_router(&self, router: Arc<TriggerRouter>) {
        if self.router.set(router).is_err() {
            tracing::warn!("completion emitter router already bound; ignoring rebind");
        }
    }
}

impl RunFinalizedHook for CompletionEmitter {
    fn on_finalized<'a>(&'a self, run: &'a RunRecord) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            let status = match run.status {
                RunStatus::Succeeded => CompletedStatus::Succeeded,
                RunStatus::Failed => CompletedStatus::Failed,
                // Cancelled never completes.
                _ => return,
            };
            let automation_name = match self.automations.get(&run.automation_id).await {
                Ok(Some(automation)) => automation.name,
                Ok(None) => run.automation_id.clone(),
                Err(err) => {
                    tracing::warn!(error = %err, "name lookup failed");
                    run.automation_id.clone()
                }
            };
            if status == CompletedStatus::Failed {
                self.notifier
                    .run_failed(failure_notice(run, &automation_name));
            }
            let result = summarize_run_result(run);
            self.events.emit(AutomationEvent::Completed {
                automation_id: run.automation_id.clone(),
                automation_name,
                run_id: run.id.clone(),
                status,
                result: result.clone(),
            });
            if let Some(router) = self.router.get() {
                router
                    .handle_event(&CuratedEvent::AutomationCompleted {
                        automation_id: run.automation_id.clone(),
                        run_id: run.id.clone(),
                        status,
                        result,
                        chain: run.checkpoint.trigger.chain.clone(),
                    })
                    .await;
            }
        })
    }
}

/// The ⟨its result⟩ token a chained trigger reads: the run error on
/// failure; else the last-finished step's outputs, coerced with the literal
/// substitution chips use. The checkpoint's BTreeMap keeps no insertion
/// order, so "last-finished" is the entry with the greatest finish/start
/// stamp.
///
/// On a same-millisecond (finished_at, started_at) tie, this selects the
/// lexically greatest stepRef. The checkpoint has no execution sequence, so
/// completion order cannot be reconstructed from it. The tie only affects a
/// chained automation when terminal steps share a millisecond; sequential
/// runs are monotonic and unaffected.
pub(crate) fn summarize_run_result(run: &RunRecord) -> String {
    if run.status == RunStatus::Failed {
        return run
            .checkpoint
            .error
            .clone()
            .unwrap_or_else(|| "automation failed".to_string());
    }
    let last = run
        .checkpoint
        .steps
        .values()
        .filter(|e| !e.kind.is_engine_marker())
        .max_by_key(|e| (e.finished_at, e.started_at));
    let Some(outputs) = last.and_then(|entry| entry.shown_outputs()) else {
        return String::new();
    };
    let mut values = outputs.values();
    match (values.next(), values.next()) {
        (None, _) => String::new(),
        (Some(single), None) => TokenValue::from_json(single)
            .map(|value| value.coerce_to_string())
            .unwrap_or_default(),
        _ => serde_json::to_string(outputs).unwrap_or_default(),
    }
}
