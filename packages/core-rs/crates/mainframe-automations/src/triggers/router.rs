//! Event-trigger router + chaining. Bindings are derived from the enabled
//! automations on every event — no armed in-memory state to drift (same
//! philosophy as the schedule sweep). Chaining short-circuits: the
//! CompletionEmitter emits the `automation.completed` WS event AND routes it as
//! a `CuratedEvent` directly, so the `EventSource` port stays app-events-only
//! (`session.finished`).

use std::collections::HashSet;
use std::sync::Arc;

use serde_json::{Value, json};
use tokio::sync::broadcast::error::RecvError;

use crate::domain::{AutomationEventName, Trigger};
use crate::ports::{CompletedStatus, CuratedEvent, EventSource};
use crate::store::{AutomationRecord, AutomationStore, RunTriggerContext, RunTriggerKind};

use super::fire::TriggerFirer;

/// Excludes chats owned by an in-flight ask_agent wait from
/// `session.finished`: that chat's completion already drives its own step —
/// treating it as a fresh event too would double-fire. `AgentVerb`
/// implements this over its wait map.
pub trait AgentOwnedChats: Send + Sync {
    fn is_agent_owned(&self, chat_id: &str) -> bool;
}

impl AgentOwnedChats for crate::engine::AgentVerb {
    fn is_agent_owned(&self, chat_id: &str) -> bool {
        self.wait_key(chat_id).is_some()
    }
}

/// One armed event trigger.
pub struct EventTriggerBinding {
    pub automation_id: String,
    pub trigger_id: String,
    pub event: AutomationEventName,
    /// For the chaining selectors: only fire when the source automation
    /// matches (unset = any).
    pub project_filter: Option<String>,
    pub automation_filter: Option<String>,
}

impl EventTriggerBinding {
    fn accepts_source_of(&self, event: &CuratedEvent) -> bool {
        let unset_or = |filter: &Option<String>, id: &String| {
            filter.as_ref().is_none_or(|filter| filter == id)
        };
        match event {
            CuratedEvent::SessionFinished { project_id, .. } => {
                self.automation_filter.is_none() && unset_or(&self.project_filter, project_id)
            }
            CuratedEvent::AutomationCompleted { automation_id, .. } => {
                unset_or(&self.automation_filter, automation_id)
            }
        }
    }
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
                    project_filter: event.project_id.clone(),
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
    is_agent_owned: &dyn Fn(&str) -> bool,
) -> Vec<EventTriggerMatch> {
    let (wanted, tokens, dedup_source, chain) = match event {
        CuratedEvent::SessionFinished {
            chat_id, reason, ..
        } => {
            if is_agent_owned(chat_id) {
                return Vec::new();
            }
            (
                AutomationEventName::SessionFinished,
                json!({"result": reason, "chatId": chat_id}),
                chat_id.clone(),
                Vec::new(),
            )
        }
        CuratedEvent::AutomationCompleted {
            automation_id,
            run_id,
            status,
            result,
            chain,
        } => {
            let wanted = match status {
                CompletedStatus::Succeeded => AutomationEventName::AutomationFinished,
                CompletedStatus::Failed => AutomationEventName::AutomationFailed,
            };
            let chain = [chain.as_slice(), std::slice::from_ref(automation_id)].concat();
            (wanted, json!({"result": result}), run_id.clone(), chain)
        }
    };

    let mut fired = HashSet::new();
    bindings
        .iter()
        .filter(|binding| binding.event == wanted && binding.accepts_source_of(event))
        .filter(|binding| !chain.contains(&binding.automation_id))
        // One event starts an automation once, however many of its triggers match.
        .filter(|binding| fired.insert(binding.automation_id.as_str()))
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
    agent_owned: Option<Arc<dyn AgentOwnedChats>>,
}

impl TriggerRouter {
    pub fn new(
        automations: AutomationStore,
        firer: Arc<TriggerFirer>,
        agent_owned: Option<Arc<dyn AgentOwnedChats>>,
    ) -> Self {
        Self {
            automations,
            firer,
            agent_owned,
        }
    }

    pub async fn handle_event(&self, event: &CuratedEvent) {
        let enabled = match self.automations.list_enabled().await {
            Ok(enabled) => enabled,
            Err(err) => {
                tracing::error!(error = %err, "listing automations failed");
                return;
            }
        };
        let bindings = event_bindings(&enabled);
        let agent_owned = self.agent_owned.clone();
        let is_owned = move |chat_id: &str| {
            agent_owned
                .as_ref()
                .is_some_and(|chats| chats.is_agent_owned(chat_id))
        };
        for matched in match_event_triggers(&bindings, event, &is_owned) {
            let context = RunTriggerContext {
                kind: RunTriggerKind::Event,
                trigger_id: Some(matched.trigger_id.clone()),
                payload: Some(matched.tokens),
                chain: matched.chain,
                ..RunTriggerContext::manual()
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
