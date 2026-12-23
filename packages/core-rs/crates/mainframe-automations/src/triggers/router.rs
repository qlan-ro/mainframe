//! Event-trigger router + chaining. Bindings are derived from the enabled
//! automations on every event — no armed in-memory state to drift (same
//! philosophy as the schedule sweep). Chaining short-circuits: the
//! CompletionEmitter emits the `automation.completed` WS event AND routes it as
//! a `CuratedEvent` directly, so the `EventSource` port stays app-events-only
//! (`session.finished`).

use std::sync::Arc;

use serde_json::{Value, json};
use tokio::sync::broadcast::error::RecvError;

use crate::domain::{AutomationEventName, Trigger};
use crate::ports::{CompletedStatus, CuratedEvent, EventSource};
use crate::store::{AutomationRecord, AutomationStore, RunTriggerContext, RunTriggerKind};

use super::fire::TriggerFirer;

/// One armed event trigger.
pub struct EventTriggerBinding {
    pub automation_id: String,
    pub trigger_id: String,
    pub event: AutomationEventName,
    /// For the chaining selectors: only fire when the source automation
    /// matches (unset = any).
    pub automation_filter: Option<String>,
}

pub struct EventTriggerMatch {
    pub automation_id: String,
    pub trigger_id: String,
    /// Flat token bag frozen as the run's `trigger.payload`.
    pub tokens: Value,
    /// The second half of the dedup key (`<triggerId>|<source>`): the chat
    /// id or the source run id — a re-emitted event never double-fires.
    pub dedup_source: String,
    /// The automations that led here, frozen as the run's `trigger.chain`.
    pub chain: Vec<String>,
}

pub(crate) fn event_bindings(automations: &[AutomationRecord]) -> Vec<EventTriggerBinding> {
    let mut bindings = Vec::new();
    for automation in automations {
        for trigger in &automation.definition.triggers {
            if let Trigger::Event(event) = trigger {
                bindings.push(EventTriggerBinding {
                    automation_id: automation.id.clone(),
                    trigger_id: event.id.clone(),
                    event: event.event,
                    automation_filter: event.automation_id.clone(),
                });
            }
        }
    }
    bindings
}

/// Matches bindings against one event. The
/// `automation.finished`/`automation.failed` selectors both filter the ONE
/// `automation.completed` event by status, and never fire an automation the
/// chain has already been through: each run is a fresh dedup source, so a
/// cycle would keep firing for good.
pub(crate) fn match_event_triggers(
    bindings: &[EventTriggerBinding],
    event: &CuratedEvent,
) -> Vec<EventTriggerMatch> {
    let (wanted, tokens, dedup_source) = match event {
        CuratedEvent::SessionFinished { chat_id, reason } => (
            AutomationEventName::SessionFinished,
            json!({"result": reason, "chatId": chat_id}),
            chat_id.clone(),
        ),
        CuratedEvent::AutomationCompleted {
            run_id,
            status,
            result,
            ..
        } => {
            let wanted = match status {
                CompletedStatus::Succeeded => AutomationEventName::AutomationFinished,
                CompletedStatus::Failed => AutomationEventName::AutomationFailed,
            };
            (wanted, json!({"result": result}), run_id.clone())
        }
    };

    let (source_automation, chain) = match event {
        CuratedEvent::AutomationCompleted {
            automation_id,
            chain,
            ..
        } => {
            let mut chain = chain.clone();
            chain.push(automation_id.clone());
            (Some(automation_id.as_str()), chain)
        }
        CuratedEvent::SessionFinished { .. } => (None, Vec::new()),
    };
    bindings
        .iter()
        .filter(|binding| binding.event == wanted)
        .filter(|binding| !chain.contains(&binding.automation_id))
        .filter(
            |binding| match (&binding.automation_filter, source_automation) {
                (Some(filter), Some(source)) => filter == source,
                (Some(_), None) => false,
                (None, _) => true,
            },
        )
        .map(|binding| EventTriggerMatch {
            automation_id: binding.automation_id.clone(),
            trigger_id: binding.trigger_id.clone(),
            tokens: tokens.clone(),
            dedup_source: dedup_source.clone(),
            chain: chain.clone(),
        })
        .collect()
}

pub struct TriggerRouter {
    automations: AutomationStore,
    firer: Arc<TriggerFirer>,
}

impl TriggerRouter {
    pub fn new(automations: AutomationStore, firer: Arc<TriggerFirer>) -> Self {
        Self { automations, firer }
    }

    pub async fn handle_event(&self, event: &CuratedEvent) {
        if let CuratedEvent::SessionFinished { chat_id, .. } = event {
            match self.automations.owns_chat(chat_id).await {
                Ok(false) => {}
                // The chat's own step already acts on its ending.
                Ok(true) => return,
                Err(err) => {
                    tracing::error!(chat_id, error = %err, "chat ownership lookup failed");
                    return;
                }
            }
        }
        let enabled = match self.automations.list_enabled().await {
            Ok(enabled) => enabled,
            Err(err) => {
                tracing::error!(error = %err, "listing automations failed");
                return;
            }
        };
        let bindings = event_bindings(&enabled);
        for matched in match_event_triggers(&bindings, event) {
            let context = RunTriggerContext {
                payload: Some(matched.tokens),
                chain: matched.chain,
                ..RunTriggerContext::fired_by(RunTriggerKind::Event, &matched.trigger_id)
            };
            let dedup_key = format!("{}|{}", matched.trigger_id, matched.dedup_source);
            if let Err(err) = self
                .firer
                .fire_run(&matched.automation_id, context, Some(dedup_key))
                .await
            {
                tracing::error!(
                    automation_id = matched.automation_id,
                    error = %err,
                    "fire failed"
                );
            }
        }
    }
}

/// Subscribes an EventSource and dispatches until the sender closes
/// (armed by the facade).
pub fn spawn_event_loop(
    router: Arc<TriggerRouter>,
    source: Arc<dyn EventSource>,
) -> tokio::task::JoinHandle<()> {
    let mut rx = source.subscribe();
    tokio::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(event) => router.handle_event(&event).await,
                Err(RecvError::Lagged(missed)) => {
                    tracing::warn!(missed, "event router lagged; some events dropped");
                }
                Err(RecvError::Closed) => break,
            }
        }
    })
}
