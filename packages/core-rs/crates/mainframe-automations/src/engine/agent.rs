//! ask_agent verb + durable agent wait. The verb starts a chat, parks the
//! step `waiting` with its chatId stamped on the checkpoint entry, and
//! spawns a watch task; the settle path (agent_settle.rs) writes the outcome
//! and re-advances. There is no agent_waits table: the checkpoint entry IS
//! the durable record, and `resume_run_watches` re-attaches after a restart.

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, Mutex as StdMutex, MutexGuard, OnceLock};

use crate::domain::AskAgentStep;
use crate::ports::AgentPort;
use crate::store::{RunRecord, RunStore, StepKind, StepStatus};

use super::agent_start::{ChatStart, ChatStarts};
use super::cancel::AgentWaitRegistry;
use super::{BoxFuture, RunAdvancer, StepOutcome, VerbContext};

#[derive(Clone)]
pub(crate) struct WaitKey {
    pub run_id: String,
    pub step_ref: String,
}

pub struct AgentVerb {
    #[cfg(feature = "testkit")]
    watchers: StdMutex<HashMap<String, tokio::task::JoinHandle<()>>>,
    pub(crate) port: Arc<dyn AgentPort>,
    pub(crate) store: RunStore,
    waits: StdMutex<HashMap<String, WaitKey>>,
    starts: ChatStarts,
    pub(crate) advancer: OnceLock<Arc<dyn RunAdvancer>>,
}

impl AgentVerb {
    pub fn new(port: Arc<dyn AgentPort>, store: RunStore) -> Arc<Self> {
        Arc::new(Self {
            #[cfg(feature = "testkit")]
            watchers: StdMutex::new(HashMap::new()),
            port,
            store,
            waits: StdMutex::new(HashMap::new()),
            starts: ChatStarts::default(),
            advancer: OnceLock::new(),
        })
    }

    /// Two-phase init: the Interpreter owns the VerbPorts that contain this
    /// verb, so the advancer is bound after construction.
    pub(crate) fn bind_advancer(&self, advancer: Arc<dyn RunAdvancer>) {
        if self.advancer.set(advancer).is_err() {
            tracing::warn!("agent verb advancer already bound; ignoring rebind");
        }
    }

    pub async fn execute(
        self: &Arc<Self>,
        step: &AskAgentStep,
        ctx: VerbContext<'_>,
    ) -> StepOutcome {
        // Re-entry while a wait is already registered: keep waiting, never
        // start a second chat.
        if self.is_waiting_on(ctx.run_id, ctx.step_ref) {
            return StepOutcome::Wait { wake_at: None };
        }

        let start = ChatStart::new(step, &ctx);
        // Detached: a cancel drops this future, and a start dropped half way
        // would leave a chat running that no run knows about.
        let (verb, starting) = (self.clone(), self.starts.begin(ctx.run_id));
        let started = tokio::spawn(async move {
            let _starting = starting;
            verb.start_chat(start).await
        });
        started.await.unwrap_or_else(|err| StepOutcome::Failed {
            error: format!("agent chat start failed: {err}"),
        })
    }

    /// Boot/restart path: re-attach a watch for every `waiting` ask_agent
    /// entry (its chatId is on the checkpoint — the wait is durable).
    pub(crate) fn resume_run_watches(self: &Arc<Self>, run: &RunRecord) {
        if run.status.is_terminal() {
            return;
        }
        for (step_ref, entry) in &run.checkpoint.steps {
            if entry.status != StepStatus::Waiting || entry.kind != StepKind::AskAgent {
                continue;
            }
            let Some(chat_id) = &entry.chat_id else {
                // Unreachable by construction (waiting is committed with the
                // chatId in one patch); log instead of guessing.
                tracing::error!(
                    run_id = run.id,
                    step_ref,
                    "waiting ask_agent entry has no chatId"
                );
                continue;
            };
            if self.wait_key(chat_id).is_some() {
                continue;
            }
            self.register(
                chat_id,
                WaitKey {
                    run_id: run.id.clone(),
                    step_ref: step_ref.clone(),
                },
            );
            self.spawn_watch(chat_id.clone());
        }
    }

    pub(crate) fn spawn_watch(self: &Arc<Self>, chat_id: String) {
        let verb = self.clone();
        #[cfg(feature = "testkit")]
        let key = chat_id.clone();
        let handle = tokio::spawn(async move {
            let outcome = verb.port.watch(&chat_id).await;
            verb.settle(&chat_id, outcome).await;
        });
        #[cfg(feature = "testkit")]
        self.watchers.lock_recover().insert(key, handle);
        #[cfg(not(feature = "testkit"))]
        drop(handle);
    }

    pub(crate) fn spawn_chat_cancel(&self, chat_id: String) {
        let port = self.port.clone();
        tokio::spawn(async move {
            if let Err(err) = port.cancel(&chat_id).await {
                tracing::warn!(chat_id, error = %err, "agent chat cancel failed");
            }
        });
    }

    pub(crate) fn register(&self, chat_id: &str, key: WaitKey) {
        self.lock_waits().insert(chat_id.to_string(), key);
    }

    pub(crate) fn wait_key(&self, chat_id: &str) -> Option<WaitKey> {
        self.lock_waits().get(chat_id).cloned()
    }

    /// Whether this call is the one that removed it.
    pub(crate) fn remove_wait(&self, chat_id: &str) -> bool {
        self.lock_waits().remove(chat_id).is_some()
    }

    fn is_waiting_on(&self, run_id: &str, step_ref: &str) -> bool {
        self.lock_waits()
            .values()
            .any(|key| key.run_id == run_id && key.step_ref == step_ref)
    }

    /// Poisoned-map recovery matches advance.rs's lock_map rationale.
    fn lock_waits(&self) -> MutexGuard<'_, HashMap<String, WaitKey>> {
        self.waits.lock_recover()
    }
}

/// Cancel_run purges the run's registrations in the same pass, so a chat
/// that finishes later finds nothing to wake — and the chat itself is told
/// to stop (best-effort).
impl AgentWaitRegistry for AgentVerb {
    fn clear_for_run(&self, run_id: &str) {
        let cleared: Vec<String> = {
            let mut waits = self.lock_waits();
            let chat_ids: Vec<String> = waits
                .iter()
                .filter(|(_, key)| key.run_id == run_id)
                .map(|(chat_id, _)| chat_id.clone())
                .collect();
            for chat_id in &chat_ids {
                waits.remove(chat_id);
            }
            chat_ids
        };
        for chat_id in cleared {
            self.spawn_chat_cancel(chat_id);
        }
    }

    fn starts_settled<'a>(&'a self, run_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(self.starts.settled(run_id))
    }
}

#[cfg(feature = "testkit")]
impl AgentVerb {
    pub async fn wait_for_watcher(&self, chat_id: &str) -> Result<(), &'static str> {
        let handle = self.watchers.lock_recover().remove(chat_id);
        if let Some(handle) = handle {
            handle.await.map_err(|_| "agent watcher failed")
        } else {
            Err("missing agent watcher")
        }
    }
}
