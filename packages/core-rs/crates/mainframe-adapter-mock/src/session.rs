use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use mainframe_adapter_api::{AdapterError, SessionSink};
use mainframe_types::adapter::{AdapterProcess, AdapterProcessStatus, SessionOptions};
use mainframe_types::orchestration::OrchestrationMcpLaunch;
use mainframe_types::sync::LockExt as _;

use crate::adapter::DEFAULT_ID;
use crate::fixture::{RecordedEvent, ReplayState};
use crate::history::recorded_session_id;
use crate::pump::{self, Pump};
use crate::recorded_method::RecordedMethod;
use crate::task_bridge::TaskBridge;
use crate::turn::{SessionState, Turn};

/// Recordings bake the absolute project root they were captured against; fixtures
/// write this token instead so replayed paths point at the live project.
const PROJECT_PATH_PLACEHOLDER: &str = "{{PROJECT_PATH}}";

#[derive(Default)]
struct ReplayCacheState {
    by_session_id: HashMap<String, Vec<RecordedEvent>>,
    last_live_events: Option<Vec<RecordedEvent>>,
}

#[derive(Default)]
pub(crate) struct ReplayCache {
    state: Mutex<ReplayCacheState>,
}

impl ReplayCache {
    pub(crate) fn lookup(&self, session_id: &str) -> Option<Vec<RecordedEvent>> {
        let state = self.state.lock_recover();
        state
            .by_session_id
            .get(session_id)
            .cloned()
            .or_else(|| state.last_live_events.clone())
    }

    fn store(&self, events: &[RecordedEvent]) {
        let mut state = self.state.lock_recover();
        state.last_live_events = Some(events.to_vec());
        if let Some(session_id) = recorded_session_id(events) {
            state.by_session_id.insert(session_id, events.to_vec());
        }
    }
}

enum ReplaySource {
    Ready,
    Fixture {
        path: PathBuf,
        cache: Arc<ReplayCache>,
    },
    Failed(String),
}

pub struct ReplaySession {
    pub(crate) id: String,
    /// The registration this session belongs to (`mock-cli` unless the adapter
    /// was given another identity).
    pub(crate) adapter_id: String,
    /// Reports replayed subagent / background-bash work to the daemon's tracker.
    /// `None` outside the daemon (unit tests, and any caller that wires no tracker).
    pub(crate) task_bridge: Option<Arc<TaskBridge>>,
    pub(crate) project_path: String,
    pub(crate) spawned: AtomicBool,
    pub(crate) sink: Arc<Mutex<Option<Arc<dyn SessionSink>>>>,
    /// The orchestration credential of the current spawn, for `mcp_call`.
    pub(crate) orchestration: Mutex<Option<OrchestrationMcpLaunch>>,
    pub(crate) state: Arc<Mutex<SessionState>>,
    source: tokio::sync::Mutex<ReplaySource>,
    /// An unsent from-message fork's cut: the history replays the parent's
    /// recording up to, not including, the message with this id.
    pub(crate) fork_cut: Option<String>,
}

impl ReplaySession {
    pub fn new(options: SessionOptions, events: Vec<RecordedEvent>) -> Self {
        // Once the fork has sent, it has its own session and no cut applies.
        let fork_cut = match options.chat_id {
            Some(_) => None,
            None => options
                .fork_source
                .as_ref()
                .and_then(|source| source.last_turn_id.clone()),
        };
        Self {
            fork_cut,
            id: options.mainframe_chat_id,
            adapter_id: DEFAULT_ID.to_string(),
            task_bridge: None,
            project_path: options.project_path,
            spawned: AtomicBool::new(false),
            sink: Arc::new(Mutex::new(None)),
            orchestration: Mutex::new(None),
            state: Arc::new(Mutex::new(SessionState::new(events))),
            source: tokio::sync::Mutex::new(ReplaySource::Ready),
        }
    }

    /// Attach the background-task bridge. Builder-style so the three constructors
    /// keep their signatures.
    pub(crate) fn with_bridge(mut self, bridge: Option<Arc<TaskBridge>>) -> Self {
        self.task_bridge = bridge;
        self
    }

    pub(crate) fn with_adapter_id(mut self, adapter_id: &str) -> Self {
        adapter_id.clone_into(&mut self.adapter_id);
        self
    }

    pub(crate) fn from_fixture(
        options: SessionOptions,
        path: PathBuf,
        cache: Arc<ReplayCache>,
    ) -> Self {
        let mut session = Self::new(options, Vec::new());
        session.source = tokio::sync::Mutex::new(ReplaySource::Fixture { path, cache });
        session
    }

    pub(crate) fn failed(options: SessionOptions, message: String) -> Self {
        let mut session = Self::new(options, Vec::new());
        session.source = tokio::sync::Mutex::new(ReplaySource::Failed(message));
        session
    }

    pub(crate) async fn ensure_loaded(&self) -> Result<(), AdapterError> {
        let mut source = self.source.lock().await;
        let (path, cache) = match &*source {
            ReplaySource::Ready => return Ok(()),
            ReplaySource::Failed(message) => return Err(AdapterError::Message(message.clone())),
            ReplaySource::Fixture { path, cache } => (path.clone(), Arc::clone(cache)),
        };
        let text = tokio::fs::read_to_string(&path).await.map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                AdapterError::Message(format!(
                    "mock-cli: fixture not found: {} — add or generate the NDJSON fixture",
                    path.display()
                ))
            } else {
                AdapterError::Io(error)
            }
        })?;
        let text = text.replace(PROJECT_PATH_PLACEHOLDER, &self.project_path);
        let events = crate::parse_fixture(&text)?;
        cache.store(&events);
        self.state.lock_recover().replay = ReplayState::new(events);
        *source = ReplaySource::Ready;
        Ok(())
    }

    pub(crate) fn process_info(&self) -> AdapterProcess {
        AdapterProcess {
            id: self.id.clone(),
            adapter_id: self.adapter_id.clone(),
            chat_id: self.id.clone(),
            pid: -1,
            status: AdapterProcessStatus::Ready,
            project_path: self.project_path.clone(),
            model: None,
        }
    }

    /// Replay the outputs the `expected` input marker releases; a desync is
    /// reported to the sink as an error.
    pub(crate) async fn advance(&self, expected: RecordedMethod) {
        let turn = self.state.lock_recover().take_interaction(expected);
        match turn {
            Ok(turn) => self.emit(turn).await,
            Err(error) => {
                if let Some(sink) = self.sink() {
                    sink.on_error(error);
                }
            }
        }
    }

    /// Apply the turn's file effects, then replay its sink events on a pump.
    /// A turn whose session was killed meanwhile is dropped.
    pub(crate) async fn emit(&self, turn: Turn) {
        let batch = pump::apply_effects(&self.project_path, turn.batch, || {
            self.state.lock_recover().epoch == turn.epoch
        })
        .await;
        let Some(sink) = self.sink() else {
            return;
        };
        {
            let mut state = self.state.lock_recover();
            if state.epoch != turn.epoch {
                return;
            }
            // A batch carrying the turn's `onResult` marks the session busy until
            // the pump dispatches it — the window in which a prompt is queued.
            if batch.iter().any(pump::is_result) {
                state.turn_in_flight = true;
            }
        }
        Pump {
            chat_id: self.id.clone(),
            project_path: self.project_path.clone(),
            state: Arc::clone(&self.state),
            sink,
            bridge: self.task_bridge.clone(),
            orchestration: self.orchestration.lock_recover().clone(),
        }
        .spawn(Turn { batch, ..turn });
    }

    /// `true` when the prompt was parked behind the running turn instead of
    /// replayed. The daemon only hands over a uuid for a send it has already
    /// marked queued, so a uuid-less send always replays.
    pub(crate) fn queue_prompt(&self, uuid: String) -> bool {
        let mut state = self.state.lock_recover();
        if !state.turn_in_flight {
            return false;
        }
        tracing::debug!(chat_id = %self.id, %uuid, "mock-cli queued a prompt sent mid-turn");
        state.queued.push_back(uuid);
        true
    }

    /// Stop the running replay and forget anything parked behind it: a killed
    /// session replays nothing further, so a later spawn must not ack a uuid
    /// from the dead one.
    pub(crate) fn cancel_replay(&self) {
        let mut state = self.state.lock_recover();
        state.epoch += 1;
        state.turn_in_flight = false;
        state.queued.clear();
    }

    /// Drop a queued prompt; `false` when it already started or never existed.
    pub(crate) fn drop_queued_prompt(&self, uuid: &str) -> bool {
        let mut state = self.state.lock_recover();
        let before = state.queued.len();
        state.queued.retain(|queued| queued != uuid);
        before != state.queued.len()
    }

    pub(crate) fn sink(&self) -> Option<Arc<dyn SessionSink>> {
        self.sink.lock_recover().clone()
    }
}

#[cfg(test)]
#[path = "session_tests.rs"]
mod tests;
