//! Walks a recorded batch onto the sink, then hands the turn to whichever prompt
//! the daemon queued behind it. Split out of `session.rs`: the hand-off runs
//! inside the spawned replay task, so it cannot borrow the session.

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use mainframe_adapter_api::{AdapterError, SessionSink};
use mainframe_types::orchestration::OrchestrationMcpLaunch;
use mainframe_types::sync::LockExt as _;

use crate::dispatch::emit_event;
use crate::fixture::{EventDirection, RecordedEvent};
use crate::recorded_method::RecordedMethod;
use crate::task_bridge::TaskBridge;
use crate::turn::{SessionState, Turn};

const MAX_DELAY_MS: i64 = 120;

/// Per-event replay delay ceiling. Defaults to `MAX_DELAY_MS` so the suite stays
/// fast, but `E2E_MOCK_MAX_DELAY_MS` widens it for the rare test that must observe
/// a transient state (e.g. the sidebar 'working' dot) whose window would otherwise
/// collapse into the ~120ms burst and race a debounced client refetch.
fn max_delay_ms() -> i64 {
    std::env::var("E2E_MOCK_MAX_DELAY_MS")
        .ok()
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|v| *v >= 0)
        .unwrap_or(MAX_DELAY_MS)
}

pub(crate) fn is_result(event: &RecordedEvent) -> bool {
    event.dir == EventDirection::Out && event.method == RecordedMethod::OnResult
}

pub(crate) struct Pump {
    pub chat_id: String,
    pub project_path: String,
    pub state: Arc<Mutex<SessionState>>,
    pub sink: Arc<dyn SessionSink>,
    pub bridge: Option<Arc<TaskBridge>>,
    pub orchestration: Option<OrchestrationMcpLaunch>,
}

impl Pump {
    /// Replay `turn`'s outputs on a task of their own. File effects must be
    /// applied already (`apply_effects`).
    pub fn spawn(self, turn: Turn) {
        tokio::spawn(async move { self.run(turn).await });
    }

    /// Queued turns are taken under the same epoch (`next_queued_turn`), so the
    /// first turn's epoch holds for the whole run.
    async fn run(self, mut turn: Turn) {
        let epoch = turn.epoch;
        loop {
            // Only the batch carrying the turn's `onResult` owns the hand-off:
            // spawn drains and permission batches replay concurrently with it and
            // must not dequeue a prompt the running turn still owes an ack.
            let owns_turn = turn.batch.iter().any(is_result);
            if !self.play(turn).await || !owns_turn {
                return;
            }
            match self.next_queued_turn(epoch) {
                None => return,
                Some(Ok(next)) => {
                    turn = Turn {
                        batch: apply_effects(&self.project_path, next.batch, || {
                            self.is_current(epoch)
                        })
                        .await,
                        ..next
                    };
                }
                Some(Err(error)) => {
                    self.sink.on_error(error);
                    return;
                }
            }
        }
    }

    /// Checked before each callback. A kill landing between the check and the
    /// synchronous dispatch can still let that one event through; holding a lock
    /// across sink calls to close it would risk lock-order deadlocks with the
    /// chat layer, which a test adapter does not need.
    fn is_current(&self, epoch: u64) -> bool {
        self.state.lock_recover().epoch == epoch
    }

    /// `false` when the session was killed mid-replay; the rest is dropped.
    async fn play(&self, turn: Turn) -> bool {
        let ceiling = max_delay_ms();
        let started_at = tokio::time::Instant::now();
        for event in turn.batch {
            let offset = event.delay_ms.saturating_sub(turn.base).clamp(0, ceiling);
            let target = Duration::from_millis(u64::try_from(offset).unwrap_or_default());
            if let Some(remaining) = target.checked_sub(started_at.elapsed()) {
                tokio::time::sleep(remaining).await;
            }
            if !self.is_current(turn.epoch) {
                tracing::debug!(chat_id = %self.chat_id, "mock-cli dropped a killed session's replay");
                return false;
            }
            // Awaited in line, so the events after it see what the call did.
            if event.method == RecordedMethod::McpCall {
                let replayed = crate::mcp_call::replay(
                    self.sink.as_ref(),
                    self.orchestration.as_ref(),
                    &event,
                    || self.is_current(turn.epoch),
                )
                .await;
                if !replayed {
                    return false;
                }
                continue;
            }
            // Start/end the task BEFORE the message lands, so the Activity
            // panel and the transcript card appear on the same frame.
            if let Some(bridge) = self.bridge.as_ref() {
                bridge.observe(&self.chat_id, &event);
            }
            emit_event(self.sink.clone(), event);
        }
        true
    }

    /// The turn just ended: dequeue the oldest prompt the daemon parked behind it,
    /// ack it the way the CLI's `isReplay` user event does, and take its recorded
    /// turn. `None` leaves the session idle.
    fn next_queued_turn(&self, epoch: u64) -> Option<Result<Turn, AdapterError>> {
        let (uuid, next) = {
            let mut state = self.state.lock_recover();
            if !state.turn_in_flight || state.epoch != epoch {
                return None;
            }
            let Some(uuid) = state.queued.pop_front() else {
                state.turn_in_flight = false;
                return None;
            };
            let next = state.take_interaction(RecordedMethod::SendMessage);
            state.turn_in_flight = next
                .as_ref()
                .is_ok_and(|turn| turn.batch.iter().any(is_result));
            (uuid, next)
        };
        tracing::debug!(chat_id = %self.chat_id, %uuid, "mock-cli starting a queued prompt's turn");
        self.sink.on_queued_processed(&uuid);
        Some(next)
    }
}

/// Write the batch's recorded file effects and return the events left to emit.
pub(crate) async fn apply_effects(
    project_path: &str,
    batch: Vec<RecordedEvent>,
    is_current: impl Fn() -> bool,
) -> Vec<RecordedEvent> {
    let mut outputs = Vec::new();
    for event in batch {
        if event.dir == EventDirection::Fx {
            if let Err(error) = apply_file_effects(project_path, &event, &is_current).await {
                tracing::warn!(?error, "mock-cli failed to apply recorded file effect");
            }
            continue;
        }
        outputs.push(event);
    }
    outputs
}

async fn apply_file_effects(
    project_path: &str,
    event: &RecordedEvent,
    is_current: &impl Fn() -> bool,
) -> std::io::Result<()> {
    for file in &event.files {
        let path = Path::new(project_path).join(&file.path);
        if let Some(parent) = path.parent() {
            if !is_current() {
                return Ok(());
            }
            tokio::fs::create_dir_all(parent).await?;
        }
        if !is_current() {
            return Ok(());
        }
        tokio::fs::write(path, &file.content).await?;
    }
    for deleted in &event.deleted {
        let path = Path::new(project_path).join(deleted);
        if !is_current() {
            return Ok(());
        }
        match tokio::fs::remove_file(path).await {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
    }
    Ok(())
}
