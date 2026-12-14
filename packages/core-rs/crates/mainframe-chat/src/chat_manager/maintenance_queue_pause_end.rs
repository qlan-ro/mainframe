//! How the user's next prompt meets a pause left by a Stop, an interrupt or a
//! failed turn.
use super::*;

impl ChatManager {
    /// A turn the user sends past a pause lets task results through it,
    /// until a newer pause (a Stop during that turn) holds them again.
    pub(super) async fn admit_results_past_pause(&self, chat_id: &str) {
        let _queue_control = self
            .handoff_locks
            .acquire(&format!("queue-control:{chat_id}"))
            .await;
        if self.end_promptless_pause(chat_id) {
            return;
        }
        let overrides = &self.shared.pause_overrides;
        if !self.shared.queue_pauses.contains_key(chat_id)
            || overrides.admits_results.contains(chat_id)
        {
            return;
        }
        if let Err(error) = self.shared.deps.idle_queue_admit_results(chat_id) {
            tracing::warn!(chat_id, %error, "queue pause admit not saved");
        }
        overrides.admits_results.insert(chat_id.to_owned());
        info!(chat_id, "queue pause admits task results");
    }

    /// Called before the user's prompt joins the queue behind a running turn.
    pub(super) async fn end_pause_before_queueing_prompt(&self, chat_id: &str) {
        let _queue_control = self
            .handoff_locks
            .acquire(&format!("queue-control:{chat_id}"))
            .await;
        self.end_promptless_pause(chat_id);
    }

    /// A pause holds the user's queued prompts. One that holds none, parked
    /// ones aside, ends when the user sends or queues another, so it cannot
    /// catch that prompt. Callers hold `queue-control`.
    fn end_promptless_pause(&self, chat_id: &str) -> bool {
        if !self.shared.queue_pauses.contains_key(chat_id) {
            return false;
        }
        let queue = match self.shared.deps.idle_queue_list(chat_id) {
            Ok(queue) => queue,
            Err(error) => {
                tracing::warn!(chat_id, %error, "queue unreadable; pause kept");
                return false;
            }
        };
        if queue
            .iter()
            .any(|input| input.task_result_title().is_none() && !input.parked)
        {
            return false;
        }
        if let Err(error) = self.shared.deps.idle_queue_set_pause(chat_id, None) {
            tracing::warn!(chat_id, %error, "stale queue pause not cleared");
            return false;
        }
        self.shared.with_queue_write_gate(chat_id, |_| {
            self.shared.queue_pauses.remove(chat_id);
            self.shared.drop_pause_overrides(chat_id);
        });
        info!(chat_id, "queue pause with no prompts ended by a new prompt");
        self.notify_queue_changed(chat_id);
        if !queue.is_empty() {
            self.shared.schedule_maintenance_drain(chat_id);
        }
        true
    }
}
