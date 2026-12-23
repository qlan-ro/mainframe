use mainframe_types::adapter::ControlBehavior;

use super::*;

impl CodexSession {
    /// Answers the card a finished plan raised, if `response` is for it. No
    /// request waits on it in Codex, so the answer shapes the next turn.
    pub(super) async fn answer_finished_plan(
        &self,
        response: &ControlResponse,
    ) -> Result<bool, AdapterError> {
        let open = self
            .state
            .lock_recover()
            .finished_plan
            .take_if(|id| *id == response.request_id);
        if open.is_none() {
            return Ok(false);
        }
        if response.behavior == ControlBehavior::Allow {
            self.config.lock_recover().plan_mode = false;
            return Ok(true);
        }
        let feedback = response.message.clone().unwrap_or_default();
        if !feedback.trim().is_empty() {
            self.send_message_inner(feedback, Vec::new(), None, None)
                .await
                .inspect_err(|_| self.state.lock_recover().finished_plan = open)?;
        }
        Ok(true)
    }

    /// A new turn moves past a plan nobody answered.
    pub(super) fn withdraw_finished_plan(&self) {
        let open = self.state.lock_recover().finished_plan.take();
        if let Some(request_id) = open {
            let sink = self.sink.lock_recover().clone();
            sink.on_permission_cancelled(&request_id);
        }
    }
}
