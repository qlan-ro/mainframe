use super::maintenance_queue_quiescence::QueueGate;
use super::maintenance_queue_write::QueueEcho;
use super::*;
#[cfg(test)]
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_db::idle_compaction_queue::QueuedInput;
use mainframe_types::sync::LockExt as _;

/// Where a drain stopped.
enum Drained {
    Done,
    /// A restart holds work. Nothing was claimed, and the drain goes on once the hold ends.
    Held,
}

impl ChatManager {
    #[cfg(test)]
    pub(super) async fn drain_maintenance_queue(&self, chat_id: &str) -> Result<(), SendError> {
        self.drain_maintenance_queue_with_wait(chat_id, std::time::Duration::from_secs(120))
            .await
    }

    pub(super) async fn drain_maintenance_queue_with_wait(
        &self,
        chat_id: &str,
        wait: std::time::Duration,
    ) -> Result<(), SendError> {
        let result = loop {
            self.work_released().await;
            let Ok(owner) = self
                .handoff_locks
                .get(&format!("drain:{chat_id}"))
                .try_lock_owned()
            else {
                return Ok(());
            };
            let drained = self.drain_maintenance_queue_owned(chat_id, wait).await;
            drop(owner);
            if !matches!(drained, Ok(Drained::Held)) {
                break drained.map(|_| ());
            }
        };
        if result.is_ok()
            && !self.shared.maintenance.active(chat_id)
            && !self.grant_retry_pending(chat_id)
            && self
                .get_session_for_chat(chat_id)
                .is_some_and(|s| s.ready_for_input())
            && self
                .dispatchable_head(chat_id)?
                .is_some_and(|input| self.may_dispatch(chat_id, &input))
        {
            self.shared.schedule_maintenance_drain(chat_id);
        }
        result
    }

    pub(super) async fn drain_scheduled_queue(&self, chat_id: &str) -> Result<(), SendError> {
        let wait = std::time::Duration::from_secs(120);
        if !self
            .shared
            .chat_or_db(chat_id)
            .is_some_and(|chat| self.shared.holds_turn_queue(&chat.adapter_id))
        {
            return self.drain_maintenance_queue_with_wait(chat_id, wait).await;
        }
        loop {
            self.work_released().await;
            let owner = self
                .handoff_locks
                .acquire(&format!("drain:{chat_id}"))
                .await;
            let drained = self.drain_maintenance_queue_owned(chat_id, wait).await?;
            drop(owner);
            if matches!(drained, Drained::Done) {
                return Ok(());
            }
        }
    }

    async fn drain_maintenance_queue_owned(
        &self,
        chat_id: &str,
        wait: std::time::Duration,
    ) -> Result<Drained, SendError> {
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            self.wait_for_queue_interrupt(chat_id, deadline).await?;
            let lock = self
                .handoff_locks
                .acquire(&format!("maintenance:{chat_id}"))
                .await;
            let Some(mut input) = self.dispatchable_head(chat_id)? else {
                return Ok(Drained::Done);
            };
            if self.held_queue_turn_running(chat_id)
                && !self.shared.release_forced(chat_id, &input.uuid)
            {
                return self.watch_turn_hold(chat_id).map(|()| Drained::Done);
            }
            let (post, session) = self.queue_session(chat_id)?;
            match self.granted_gate(chat_id, session.as_ref(), &input).await? {
                QueueGate::Release => {}
                QueueGate::Hold => return Ok(Drained::Done),
                QueueGate::Cancelled => continue,
                QueueGate::Wait(after) => {
                    drop(lock);
                    self.wait_for_queue_readiness(chat_id, deadline, after)
                        .await?;
                    continue;
                }
            }
            let _send = self.lifecycle.begin_send(chat_id).await;
            let queue_control = self
                .handoff_locks
                .acquire(&format!("queue-control:{chat_id}"))
                .await;
            if let Some(stopped) = self.stopped_before_claim(chat_id, &input)? {
                return Ok(stopped);
            }
            if !self.begin_queue_turn(chat_id, &post, &mut input)? {
                continue;
            }
            self.deliver_maintenance_input(chat_id, &post, &session, input, queue_control)
                .await?;
            if self.shared.holds_turn_queue(session.adapter_id()) {
                return Ok(Drained::Done);
            }
        }
    }

    /// Asked once the send is registered: a restart counts that send, or this sees its hold.
    fn stopped_before_claim(
        &self,
        chat_id: &str,
        input: &QueuedInput,
    ) -> Result<Option<Drained>, SendError> {
        if self.shared.maintenance.active(chat_id)
            || self
                .shared
                .queue_input_paused(chat_id, input.task_result_uuid())
            || self.pause_if_read_only(chat_id)?
        {
            return Ok(Some(Drained::Done));
        }
        let held = self.lifecycle.work_hold().is_held();
        Ok(held.then_some(Drained::Held))
    }

    fn queue_session(&self, chat_id: &str) -> Result<super::send_entry::LiveSession, SendError> {
        self.require_live_session(chat_id).inspect_err(|_| {
            self.pause_failed_drain(chat_id);
        })
    }

    async fn deliver_maintenance_input(
        &self,
        chat_id: &str,
        post: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        mut input: QueuedInput,
        queue_control: tokio::sync::OwnedMutexGuard<()>,
    ) -> Result<(), SendError> {
        self.record_message_context(post, chat_id, &input.content);
        let prior = super::send::delivery::PriorState::of(post);
        if !self.guard_queue_write(chat_id, post, session.as_ref(), &input) {
            self.set_working(post, &now_iso8601());
        }
        let held_queue = self.shared.holds_turn_queue(session.adapter_id());
        if held_queue {
            self.shared
                .messages
                .lock_recover()
                .move_to_end(chat_id, &input.message.id);
        }
        let waits_for_echo = session.acknowledges_queued_input_by_echo();
        if waits_for_echo {
            self.shared
                .active_queue_echoes
                .insert(chat_id.to_owned(), QueueEcho::of(&input));
        }
        drop(queue_control);
        if waits_for_echo && input.task_result_title().is_some() {
            self.emit_chat_updated(chat_id);
        }
        let text = match self.queued_turn_text(chat_id, &input) {
            Ok(text) => text,
            Err(error) => {
                return self
                    .handle_failed_queue_write(chat_id, post, session, &mut input, prior, error);
            }
        };
        let result = super::maintenance_queue_payload::dispatch(session, &input, text).await;
        if let Err(error) = result {
            return self
                .handle_failed_queue_write(chat_id, post, session, &mut input, prior, error);
        }
        if waits_for_echo {
            self.shared
                .schedule_queue_echo_timeout(chat_id, QueueEcho::of(&input));
            return Ok(());
        }
        self.finish_queue_dispatch(chat_id, &input, held_queue)
    }

    fn finish_queue_dispatch(
        &self,
        chat_id: &str,
        input: &QueuedInput,
        held_queue: bool,
    ) -> Result<(), SendError> {
        self.shared.deps.idle_queue_remove(chat_id, &input.uuid)?;
        self.shared.queued_contexts.forget(chat_id, &input.uuid);
        self.remove_queued_ref(chat_id, &input.uuid);
        if input.task_result_title().is_some() {
            self.refresh_agent_lineage(chat_id);
        }
        self.confirm_queued_message(chat_id, &input.message.id, held_queue);
        self.event_handler.emit_display(chat_id);
        self.event_handler
            .notify_chat_surface(self.shared.turn_started_event(chat_id));
        Ok(())
    }
    pub(super) fn confirm_queued_message(&self, chat_id: &str, id: &str, held_queue: bool) {
        self.unqueue_message(chat_id, id, held_queue);
        self.shared.message_inserted(chat_id);
    }

    fn unqueue_message(&self, chat_id: &str, id: &str, held_queue: bool) {
        let mut messages = self.shared.messages.lock_recover();
        if !held_queue {
            messages.strip_queued_and_move_to_end(chat_id, id);
            return;
        }
        messages.update_in_place(chat_id, |msg| {
            if msg.id != id {
                return false;
            }
            let Some(meta) = msg.metadata.as_mut() else {
                return false;
            };
            meta.remove("uuid");
            meta.remove("queueDelivery");
            meta.remove("queued").is_some()
        });
    }
}

#[cfg(test)]
#[path = "maintenance_queue_wait_tests.rs"]
pub(super) mod wait_tests;
