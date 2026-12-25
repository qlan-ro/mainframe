//! One correlation channel per session for `control_request`/`control_response`
//! round-trips. Fire-and-forget callers use [`ControlRequestChannel::send`];
//! awaiting callers use [`ControlRequestChannel::send_awaiting`]. A single pending
//! map is drained by `events.rs` via [`ControlRequestChannel::resolve`], and by
//! session close via [`ControlRequestChannel::drain_all_as_failed`].

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use nanoid::nanoid;
use serde_json::{Value, json};
use tokio::sync::oneshot;

pub type Raw = Option<Value>;

/// The stdin write handle the session hands to `send`/`send_awaiting` (`None`
/// when the process is gone): bytes are queued for the session's stdin writer
/// task without waiting, so a full queue is reported rather than buffered.
pub type StdinTx = mainframe_runtime::process::StdinWriter;
pub use mainframe_runtime::process::StdinWriteError;

/// When provided, `resolve` fulfills only on a response the predicate accepts —
/// intermediate acks are ignored.
pub(crate) type TerminalPred = Box<dyn Fn(&Raw) -> bool + Send + Sync>;

pub(crate) type ResponseCallback = Box<dyn FnOnce(&Raw) + Send>;

const DEFAULT_TIMEOUT: Duration = Duration::from_secs(5);
// The CLI settles the switch before it answers set_model; its changelog cites up to 15 s.
const SET_MODEL_TIMEOUT: Duration = Duration::from_secs(20);

fn default_timeout(request: &Value) -> Duration {
    match request.get("subtype").and_then(Value::as_str) {
        Some("set_model") => SET_MODEL_TIMEOUT,
        _ => DEFAULT_TIMEOUT,
    }
}

struct Pending {
    on_response: Option<ResponseCallback>,
    is_terminal: Option<TerminalPred>,
    done: oneshot::Sender<Raw>,
}

/// Options for [`ControlRequestChannel::send_awaiting`].
pub struct SendAwaitingOpts {
    pub label: String,
    pub timeout_ms: Option<u64>,
    pub is_terminal: Option<TerminalPred>,
}

type PendingMap = Arc<Mutex<HashMap<String, Pending>>>;

pub struct ControlRequestChannel {
    pending: PendingMap,
    session_id: String,
}

struct PendingRequest {
    pending: PendingMap,
    id: String,
}

impl Drop for PendingRequest {
    fn drop(&mut self) {
        let entry = self.pending.lock_recover().remove(&self.id);
        drop(entry);
    }
}

impl ControlRequestChannel {
    /// Logs go through the global `tracing` subscriber, so only the `sessionId`
    /// (carried on every log) is kept.
    pub fn new(session_id: String) -> Self {
        Self {
            pending: Arc::new(Mutex::new(HashMap::new())),
            session_id,
        }
    }

    /// Queue a `control_request`; the id to correlate its response with. A
    /// missing stdin still yields an id (the caller's await then times out);
    /// a closed or full queue is the error.
    pub fn send(
        &self,
        stdin: Option<&StdinTx>,
        request: &Value,
    ) -> Result<String, StdinWriteError> {
        let request_id = nanoid!();
        Self::write(stdin, request, &request_id)?;
        Ok(request_id)
    }

    /// Queue a `control_request` whose answer, whenever it comes, goes to `on_response`.
    pub(crate) fn send_with_callback(
        &self,
        stdin: Option<&StdinTx>,
        request: &Value,
        is_terminal: TerminalPred,
        on_response: ResponseCallback,
    ) -> Result<(), StdinWriteError> {
        let request_id = nanoid!();
        let entry = Pending {
            on_response: Some(on_response),
            is_terminal: Some(is_terminal),
            done: oneshot::channel().0,
        };
        self.pending
            .lock_recover()
            .insert(request_id.clone(), entry);
        Self::write(stdin, request, &request_id).inspect_err(|_| {
            self.pending.lock_recover().remove(&request_id);
        })
    }

    fn write(
        stdin: Option<&StdinTx>,
        request: &Value,
        request_id: &str,
    ) -> Result<(), StdinWriteError> {
        if let Some(tx) = stdin {
            let mut line = serde_json::to_string(&json!({
                "type": "control_request",
                "request_id": request_id,
                "request": request,
            }))
            .unwrap_or_default();
            line.push('\n');
            tx.try_write(line.into_bytes())?;
        }
        Ok(())
    }

    pub(crate) async fn send_awaiting(
        &self,
        stdin: Option<&StdinTx>,
        request: &Value,
        opts: SendAwaitingOpts,
    ) -> Raw {
        match self.send_observed(stdin, request, opts, None) {
            Ok(answer) => answer.await,
            Err(_) => None,
        }
    }

    /// Queues the request before it returns. `Err` when it never reached the CLI. The
    /// future resolves to `None` when the answer is unknown.
    pub(crate) fn send_observed(
        &self,
        stdin: Option<&StdinTx>,
        request: &Value,
        opts: SendAwaitingOpts,
        on_response: Option<ResponseCallback>,
    ) -> Result<impl Future<Output = Raw> + Send + use<>, StdinWriteError> {
        let request_id = nanoid!();
        let (tx, rx) = oneshot::channel();
        self.pending.lock_recover().insert(
            request_id.clone(),
            Pending {
                is_terminal: opts.is_terminal,
                done: tx,
                on_response,
            },
        );
        let pending = PendingRequest {
            pending: Arc::clone(&self.pending),
            id: request_id,
        };
        if let Err(error) = Self::write(stdin, request, &pending.id) {
            tracing::warn!(
                session_id = %self.session_id,
                label = %opts.label,
                %error,
                "{} control_request not written",
                opts.label
            );
            return Err(error);
        }

        let timeout = opts
            .timeout_ms
            .map_or_else(|| default_timeout(request), Duration::from_millis);
        let (session_id, label) = (self.session_id.clone(), opts.label);
        Ok(async move {
            let request_id = &pending.id;
            match tokio::time::timeout(timeout, rx).await {
                Ok(answer) => answer.ok().flatten(),
                Err(_) => {
                    tracing::warn!(
                        %session_id, %request_id, %label,
                        "{label} control_response timed out"
                    );
                    None
                }
            }
        })
    }

    /// Route a control_response to its awaiting caller. Returns false when unmatched
    /// (e.g. context-usage) or when the response is a non-terminal intermediate ack
    /// the caller's predicate rejects — in that case the caller keeps waiting.
    pub fn resolve(&self, request_id: &str, raw: Raw) -> bool {
        let mut pending = self.pending.lock_recover();
        let accepted = match pending.get(request_id) {
            None => return false,
            Some(entry) => match &entry.is_terminal {
                Some(is_terminal) => is_terminal(&raw),
                None => true,
            },
        };
        if !accepted {
            return false; // intermediate ack — keep waiting
        }
        let entry = pending.remove(request_id);
        drop(pending);
        if let Some(entry) = entry {
            if let Some(on_response) = entry.on_response {
                on_response(&raw);
            }
            let _ = entry.done.send(raw);
        }
        true
    }

    /// Fail every pending caller when the session dies, so no awaiter hangs forever.
    pub(crate) fn drain_all_as_failed(&self) {
        let drained: Vec<Pending> = self
            .pending
            .lock_recover()
            .drain()
            .map(|(_, entry)| entry)
            .collect();
        for entry in drained {
            let _ = entry.done.send(None);
        }
    }
}

#[cfg(test)]
#[path = "session_control_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "session_control_tests_cancellation.rs"]
mod tests_cancellation;
