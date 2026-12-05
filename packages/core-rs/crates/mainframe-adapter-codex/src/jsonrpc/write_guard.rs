use super::*;
use mainframe_runtime::process::{FirstWrite, LineAdmission, spawn_gated_writer};

pub(super) fn guarded_writer<W>(
    stdin: Option<W>,
    pending: Arc<Mutex<HashMap<RequestId, PendingTx>>>,
    guards: WriteGuards,
) -> mainframe_runtime::process::StdinWriter
where
    W: tokio::io::AsyncWrite + Unpin + Send + 'static,
{
    spawn_gated_writer(stdin, move |line| allow_write(line, &pending, &guards))
}

pub(super) fn allow_write(
    line: &[u8],
    pending: &Arc<Mutex<HashMap<RequestId, PendingTx>>>,
    guards: &WriteGuards,
) -> LineAdmission {
    if guards.lock_recover().is_empty() {
        return LineAdmission::Write;
    }
    let Some(id) = serde_json::from_slice::<Value>(line).ok().and_then(|msg| {
        msg.get("method")?;
        msg["id"].as_i64()
    }) else {
        return LineAdmission::Write;
    };
    let guard = guards.lock_recover().remove(&id);
    match guard {
        Some(GuardedWrite { gate, first_byte }) => LineAdmission::Gated(Box::new(GuardedRequest {
            id: RequestId::Number(id),
            pending: Arc::clone(pending),
            guard: gate,
            first_byte,
        })),
        None => LineAdmission::Write,
    }
}

/// A guarded request waiting for the writer, with the state its timeout
/// shares.
pub(super) struct GuardedWrite {
    pub(super) gate: WriteGate,
    pub(super) first_byte: Arc<FirstByte>,
}

/// Whether a guarded request's first bytes went out, decided under one lock
/// with its timeout: either the timeout comes first and no byte ever goes
/// out, or the bytes went out and the timeout reports the request
/// unconfirmed.
#[derive(Debug, Default)]
pub(super) struct FirstByte(Mutex<FirstByteState>);

#[derive(Debug, Default, PartialEq, Eq)]
enum FirstByteState {
    #[default]
    Waiting,
    Written,
    Expired,
}

impl FirstByte {
    /// The request timed out. `true` when its first bytes already went out;
    /// otherwise none ever will.
    pub(super) fn expire(&self) -> bool {
        let mut state = self.0.lock_recover();
        if *state == FirstByteState::Written {
            return true;
        }
        *state = FirstByteState::Expired;
        false
    }

    /// One attempt at the first bytes, unless the request already expired
    /// (`None`).
    fn attempt(&self, write: &mut dyn FnMut() -> FirstWrite) -> Option<FirstWrite> {
        let mut state = self.0.lock_recover();
        if *state == FirstByteState::Expired {
            return None;
        }
        let outcome = write();
        if outcome == FirstWrite::Accepted {
            *state = FirstByteState::Written;
        }
        Some(outcome)
    }
}

/// A guarded request on its way to stdin. Nothing goes out once its caller
/// stopped waiting, even when the timeout lands during the guard's check; a
/// request its guard refused, or whose write failed, answers the caller as
/// not written.
struct GuardedRequest {
    id: RequestId,
    pending: Arc<Mutex<HashMap<RequestId, PendingTx>>>,
    guard: WriteGate,
    first_byte: Arc<FirstByte>,
}

impl mainframe_runtime::process::WriteGate for GuardedRequest {
    fn admit(&mut self, write: &mut dyn FnMut() -> FirstWrite) {
        let mut outcome = None;
        if self.pending.lock_recover().contains_key(&self.id) {
            let first_byte = &self.first_byte;
            // An expired request reports a failed write to the guard, which
            // puts its prompt back unwritten.
            self.guard.admit(&mut || {
                first_byte
                    .attempt(write)
                    .map_or(FirstWrite::Failed, |attempt| *outcome.insert(attempt))
            });
        }
        let error = match outcome {
            None => cancelled_write(),
            Some(FirstWrite::Failed) => {
                JsonRpcError("Request not written: child stdin closed".into())
            }
            Some(FirstWrite::Accepted | FirstWrite::Full) => return,
        };
        if let Some(reply) = self.pending.lock_recover().remove(&self.id) {
            let _ = /* expected */ reply.send(Err(RpcFailure::NotWritten(error)));
        }
    }

    fn committed(&mut self) {
        self.guard.committed();
    }
}
