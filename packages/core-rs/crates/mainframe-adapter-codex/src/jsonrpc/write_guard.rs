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
        Some(guard) => LineAdmission::Gated(Box::new(GuardedRequest {
            id: RequestId::Number(id),
            pending: Arc::clone(pending),
            guard,
        })),
        None => LineAdmission::Write,
    }
}

/// A guarded request on its way to stdin. Nothing goes out once its caller
/// stopped waiting; a request its guard refused, or whose write failed,
/// answers the caller as not written.
struct GuardedRequest {
    id: RequestId,
    pending: Arc<Mutex<HashMap<RequestId, PendingTx>>>,
    guard: WriteGate,
}

impl mainframe_runtime::process::WriteGate for GuardedRequest {
    fn admit(&mut self, write: &mut dyn FnMut() -> FirstWrite) {
        let mut outcome = None;
        if self.pending.lock_recover().contains_key(&self.id) {
            self.guard.admit(&mut || *outcome.insert(write()));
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
