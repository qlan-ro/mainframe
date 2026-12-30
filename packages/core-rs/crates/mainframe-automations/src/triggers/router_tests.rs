//! Event router + chaining: `session.finished` starts matching
//! automations with trigger tokens (agent-owned chats excluded); run
//! finalize emits `automation.completed{status}` and the
//! `automation.finished`/`automation.failed` selectors filter it by status
//! (they are trigger selectors, not separate events), firing the chained
//! automation with ⟨its result⟩.

use std::sync::Arc;

use serde_json::{Map, json};
use tempfile::TempDir;
use tokio::sync::broadcast;

use crate::domain::{
    AutomationCreateInput, AutomationDefinition, AutomationEventName, AutomationScope,
    EventTrigger, Step, Trigger,
};
use crate::engine::test_support::{CollectingSink, FakePorts, fake_clock, run_action_step};
use crate::engine::{Interpreter, InterpreterDeps, StepOutcome};
use crate::ports::{AutomationEvent, CompletedStatus, CuratedEvent, EventSource};
use crate::store::{AutomationDb, AutomationStore, RunStore, RunTriggerContext, RunTriggerKind};
use crate::testkit::FakeNotifier;

use super::completion::CompletionEmitter;
use super::fire::TriggerFirer;
use super::router::{AgentOwnedChats, TriggerRouter, spawn_event_loop};

struct RouterHarness {
    _dir: TempDir,
    automations: AutomationStore,
    runs: RunStore,
    interpreter: Arc<Interpreter>,
    sink: Arc<CollectingSink>,
    router: Arc<TriggerRouter>,
}

struct OwnedChats(&'static str);

impl AgentOwnedChats for OwnedChats {
    fn is_agent_owned(&self, chat_id: &str) -> bool {
        chat_id == self.0
    }
}

async fn harness(ports: FakePorts, agent_owned: Option<Arc<dyn AgentOwnedChats>>) -> RouterHarness {
    let dir = tempfile::tempdir().unwrap();
    let db = AutomationDb::open(dir.path().join("automations.db"))
        .await
        .unwrap();
    let automations = AutomationStore::new(db.clone());
    let runs = RunStore::new(db);
    let sink = Arc::new(CollectingSink::default());
    let emitter = CompletionEmitter::new(
        automations.clone(),
        sink.clone(),
        Arc::new(FakeNotifier::default()),
    );
    let interpreter = Arc::new(Interpreter::new(InterpreterDeps {
        store: runs.clone(),
        ports: Arc::new(ports),
        events: sink.clone(),
        clock: fake_clock(),
        is_idempotent: None,
        agent_waits: None,
        on_finalized: Some(emitter.clone()),
    }));
    let firer = Arc::new(TriggerFirer::new(automations.clone(), interpreter.clone()));
    let router = Arc::new(TriggerRouter::new(automations.clone(), firer, agent_owned));
    emitter.bind_router(router.clone());
    RouterHarness {
        _dir: dir,
        automations,
        runs,
        interpreter,
        sink,
        router,
    }
}

async fn create(h: &RouterHarness, name: &str, triggers: Vec<Trigger>, steps: Vec<Step>) -> String {
    h.automations
        .create(AutomationCreateInput {
            name: name.to_string(),
            description: None,
            scope: AutomationScope::Global,
            project_id: None,
            definition: AutomationDefinition { triggers, steps },
        })
        .await
        .unwrap()
        .id
}

fn event_trigger(id: &str, event: AutomationEventName, filter: Option<&str>) -> Trigger {
    Trigger::Event(EventTrigger {
        project_id: None,
        id: id.to_string(),
        event,
        automation_id: filter.map(str::to_string),
    })
}

fn session_finished(chat_id: &str) -> CuratedEvent {
    CuratedEvent::SessionFinished {
        project_id: "p1".into(),
        chat_id: chat_id.to_string(),
        reason: "completed".to_string(),
    }
}

fn completed_events(sink: &CollectingSink) -> Vec<AutomationEvent> {
    sink.events
        .lock()
        .unwrap()
        .iter()
        .filter(|e| matches!(e, AutomationEvent::Completed { .. }))
        .cloned()
        .collect()
}

#[tokio::test]
async fn session_finished_fires_matching_automations_with_trigger_tokens() {
    let h = harness(FakePorts::default(), None).await;
    let watcher = create(
        &h,
        "watcher",
        vec![event_trigger(
            "e1",
            AutomationEventName::SessionFinished,
            None,
        )],
        vec![],
    )
    .await;
    // A chained-only automation must not fire on session.finished.
    let other = create(
        &h,
        "chained-only",
        vec![event_trigger(
            "c1",
            AutomationEventName::AutomationFinished,
            None,
        )],
        vec![],
    )
    .await;

    h.router.handle_event(&session_finished("chat-9")).await;

    let runs = h.runs.list_runs(&watcher, 10).await.unwrap();
    assert_eq!(runs.len(), 1);
    let trigger = &runs[0].checkpoint.trigger;
    assert_eq!(trigger.kind, RunTriggerKind::Event);
    assert_eq!(trigger.trigger_id.as_deref(), Some("e1"));
    assert_eq!(
        trigger.payload,
        Some(json!({"result": "completed", "chatId": "chat-9"})),
        "trigger tokens carry result + chatId"
    );
    assert!(h.runs.list_runs(&other, 10).await.unwrap().is_empty());

    // Same source chat again → dedup key `e1|chat-9` loses the race.
    h.router.handle_event(&session_finished("chat-9")).await;
    assert_eq!(h.runs.list_runs(&watcher, 10).await.unwrap().len(), 1);

    // A different chat is a fresh dedup source.
    h.router.handle_event(&session_finished("chat-10")).await;
    assert_eq!(h.runs.list_runs(&watcher, 10).await.unwrap().len(), 2);
}

#[tokio::test]
async fn agent_owned_chats_do_not_fire_session_finished() {
    let h = harness(
        FakePorts::default(),
        Some(Arc::new(OwnedChats("agent-chat"))),
    )
    .await;
    let watcher = create(
        &h,
        "watcher",
        vec![event_trigger(
            "e1",
            AutomationEventName::SessionFinished,
            None,
        )],
        vec![],
    )
    .await;

    // That chat's completion already drives its own ask_agent step —
    // treating it as session.finished too would double-fire.
    h.router.handle_event(&session_finished("agent-chat")).await;
    assert!(h.runs.list_runs(&watcher, 10).await.unwrap().is_empty());

    h.router.handle_event(&session_finished("other-chat")).await;
    assert_eq!(h.runs.list_runs(&watcher, 10).await.unwrap().len(), 1);
}

mod completion_tests;

struct FakeEventSource {
    tx: broadcast::Sender<CuratedEvent>,
}

impl EventSource for FakeEventSource {
    fn subscribe(&self) -> broadcast::Receiver<CuratedEvent> {
        self.tx.subscribe()
    }
}

#[tokio::test]
async fn event_loop_subscribes_and_dispatches() {
    let h = harness(FakePorts::default(), None).await;
    let watcher = create(
        &h,
        "watcher",
        vec![event_trigger(
            "e1",
            AutomationEventName::SessionFinished,
            None,
        )],
        vec![],
    )
    .await;

    let (tx, _keepalive) = broadcast::channel(8);
    let source = Arc::new(FakeEventSource { tx: tx.clone() });
    let handle = spawn_event_loop(h.router.clone(), source);

    tx.send(session_finished("chat-1")).unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(10), h.sink.wait_for(|event| {
        matches!(event, AutomationEvent::RunUpdated { run } if run.automation_id == watcher)
    })).await.unwrap();
    handle.abort();
    assert_eq!(h.runs.list_runs(&watcher, 10).await.unwrap().len(), 1);
}
