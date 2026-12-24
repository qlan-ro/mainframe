use super::*;
use crate::quiescence::Quiescence;

/// How long a protocol interrupt may go unanswered before SIGINT follows it.
pub const INTERRUPT_FALLBACK: Duration = Duration::from_secs(10);

/// The SIGINT sent when a protocol interrupt goes unanswered.
pub(crate) struct InterruptFallback {
    pub(crate) quiescence: Arc<Mutex<Quiescence>>,
    pub(crate) state: Arc<Mutex<ClaudeSessionState>>,
    pub(crate) turn: u64,
    pub(crate) child: ChildHandle,
    pub(crate) sink: Option<Weak<dyn SessionSink>>,
}

impl InterruptFallback {
    /// Signals if `timer` is still the session's fallback and its turn still
    /// runs. The quiescence lock is held through the signal, so the turn
    /// cannot end and the next one start between the check and the signal.
    pub(crate) fn fire(&self, timer: tokio::task::Id) -> bool {
        let quiescence = self.quiescence.lock_recover();
        let mut st = self.state.lock_recover();
        if st.interrupt_timer.as_ref().map(|t| t.id()) != Some(timer) {
            return false;
        }
        st.interrupt_timer = None;
        let same = st
            .child
            .as_ref()
            .is_some_and(|c| Arc::ptr_eq(&c.exited, &self.child.exited));
        if !(quiescence.fallback_applies(self.turn) && same && !self.child.exited()) {
            return false;
        }
        if let Some(sink) = self.sink.as_ref().and_then(Weak::upgrade) {
            sink.on_force_stopping();
        }
        self.child.signal(Signal::Int);
        true
    }
}

impl ClaudeSession {
    pub(super) fn install_interrupt_timer(&self, child: ChildHandle) {
        let Some(turn) = self.quiescence.lock_recover().interrupt_target() else {
            return;
        };
        let sink = self.permission_report.lock_recover().sink.clone();
        let fallback = InterruptFallback {
            quiescence: Arc::clone(&self.quiescence),
            state: self.state.clone(),
            turn,
            child,
            sink,
        };
        let session_id = self.id.clone();
        let mut current = self.state();
        let handle = tokio::spawn(async move {
            tokio::time::sleep(INTERRUPT_FALLBACK).await;
            if fallback.fire(tokio::task::id()) {
                tracing::warn!(
                    session_id = %session_id,
                    "protocol interrupt timed out, sent SIGINT fallback"
                );
            }
        });
        if let Some(previous) = current.interrupt_timer.replace(handle) {
            previous.abort();
        }
    }
    pub(crate) fn clear_interrupt_timer(&self) {
        if let Some(h) = self.state().interrupt_timer.take() {
            h.abort();
        }
    }
}
