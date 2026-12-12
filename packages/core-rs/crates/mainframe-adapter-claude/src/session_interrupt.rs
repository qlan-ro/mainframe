use super::*;
impl ClaudeSession {
    pub(super) fn install_interrupt_timer(&self, child_for_timer: ChildHandle) {
        let Some(turn) = self.quiescence.lock_recover().interrupt_target() else {
            return;
        };
        let quiescence = Arc::clone(&self.quiescence);
        let state = self.state.clone();
        let session_id = self.id.clone();
        let mut current = self.state();
        let handle = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(10_000)).await;
            let running = quiescence.lock_recover().is_running(turn);
            let mut st = state.lock_recover();
            let timer_id = st.interrupt_timer.as_ref().map(|timer| timer.id());
            if timer_id != Some(tokio::task::id()) {
                return;
            }
            st.interrupt_timer = None;
            let same = st
                .child
                .as_ref()
                .is_some_and(|c| Arc::ptr_eq(&c.exited, &child_for_timer.exited));
            if running && same && !child_for_timer.exited() {
                tracing::warn!(
                    session_id = %session_id,
                    "protocol interrupt timed out, sending SIGINT fallback"
                );
                child_for_timer.signal(Signal::Int);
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
