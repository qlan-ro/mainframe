use super::maintenance_queue_quiescence::QueueGate;
use super::maintenance_queue_write::QueueEcho;
use super::*;
#[cfg(test)]
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_db::idle_compaction_queue::QueuedInput;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    pub(super) fn held_queue_turn_running(&self, chat_id: &str) -> bool {
        self.get_active(chat_id).is_some_and(|cell| {
            let active = cell.lock_recover();
            active
                .session
                .as_ref()
                .is_some_and(|session| holds_turn_queue(session.adapter_id()))
                && is_working(&active.chat)
        })
    }

    /// Whether maintenance owns the chat's input right now, so a message has to
    /// wait its turn behind it.
    pub(super) fn input_reserved(&self, chat_id: &str) -> Result<bool, SendError> {
        let provider_busy = self
            .get_session_for_chat(chat_id)
            .is_some_and(|s| !s.ready_for_input())
            || !self.provider_quiescent(chat_id);
        Ok(self.shared.maintenance.active(chat_id)
            || provider_busy
            || self
                .shared
                .deps
                .idle_queue_list(chat_id)?
                .iter()
                .any(|input| self.shared.participates_in_dispatch(chat_id, input)))
    }

    pub(super) async fn enqueue_when_reserved(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        invocation: Option<&Invocation>,
        message: NewMessage<'_>,
    ) -> Result<Option<String>, SendError> {
        self.shared.restore_queue_pause(chat_id)?;
        if self.shared.queue_pauses.contains_key(chat_id)
            && !self.shared.maintenance.active(chat_id)
            && !self.held_queue_turn_running(chat_id)
            && !self
                .shared
                .active_queue_echoes
                .get(chat_id)
                .is_some_and(|echo| echo.task_result)
        {
            return Ok(None);
        }
        let running = self.held_queue_turn_running(chat_id);
        if !running && !self.input_reserved(chat_id)? {
            return Ok(None);
        }
        self.end_pause_before_queueing_prompt(chat_id).await;
        let queued_id = self
            .enqueue_input_as(
                chat_id,
                content,
                attachment_ids,
                invocation.cloned(),
                message,
            )
            .await?;
        if !self.shared.maintenance.active(chat_id) && !self.session_is_spawned(chat_id) {
            self.lifecycle.start_chat(chat_id).await;
        }
        if running {
            self.watch_turn_hold(chat_id)?;
        } else {
            self.shared.schedule_maintenance_drain(chat_id);
        }
        Ok(Some(queued_id))
    }

    #[cfg(test)]
    pub(super) async fn enqueue_maintenance_input(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        invocation: Option<Invocation>,
    ) -> Result<String, SendError> {
        let message = NewMessage::default();
        self.enqueue_input_as(chat_id, content, attachment_ids, invocation, message)
            .await
    }

    async fn enqueue_input_as(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        invocation: Option<Invocation>,
        typed: NewMessage<'_>,
    ) -> Result<String, SendError> {
        let outgoing = self
            .prepare_outgoing(chat_id, content, attachment_ids, typed.blocks, None)
            .await;
        let input = self.build_maintenance_input(
            chat_id,
            content,
            attachment_ids,
            invocation,
            outgoing,
            typed.id,
        );
        let message = input.message.clone();
        let uuid = input.uuid.clone();
        self.shared.deps.idle_queue_put(chat_id, &input)?;
        self.shared
            .messages
            .lock_recover()
            .append(chat_id, message.clone());
        self.record_queued_ref(chat_id, &message, uuid, content, attachment_ids);
        self.event_handler.emit_display(chat_id);
        Ok(message.id)
    }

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
        let Ok(owner) = self
            .handoff_locks
            .get(&format!("drain:{chat_id}"))
            .try_lock_owned()
        else {
            return Ok(());
        };
        let result = self.drain_maintenance_queue_owned(chat_id, wait).await;
        drop(owner);
        if result.is_ok()
            && !self.shared.maintenance.active(chat_id)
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
            .get_chat(chat_id)
            .is_some_and(|chat| holds_turn_queue(&chat.adapter_id))
        {
            return self.drain_maintenance_queue_with_wait(chat_id, wait).await;
        }
        let _owner = self
            .handoff_locks
            .acquire(&format!("drain:{chat_id}"))
            .await;
        self.drain_maintenance_queue_owned(chat_id, wait).await
    }

    async fn drain_maintenance_queue_owned(
        &self,
        chat_id: &str,
        wait: std::time::Duration,
    ) -> Result<(), SendError> {
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            self.wait_for_queue_interrupt(chat_id, deadline).await?;
            let lock = self
                .handoff_locks
                .acquire(&format!("maintenance:{chat_id}"))
                .await;
            let Some(mut input) = self.dispatchable_head(chat_id)? else {
                return Ok(());
            };
            if self.held_queue_turn_running(chat_id)
                && !self.shared.release_forced(chat_id, &input.uuid)
            {
                return self.watch_turn_hold(chat_id);
            }
            let (post, session) = self.queue_session(chat_id)?;
            match self.queue_gate(chat_id, session.as_ref(), &input) {
                QueueGate::Release => {}
                QueueGate::Hold => return Ok(()),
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
            if self.shared.maintenance.active(chat_id)
                || self
                    .shared
                    .queue_input_paused(chat_id, input.task_result_uuid())
            {
                return Ok(());
            }
            if !self.begin_queue_turn(chat_id, &post, &mut input)? {
                continue;
            }
            self.deliver_maintenance_input(chat_id, &post, &session, input, queue_control)
                .await?;
            if holds_turn_queue(session.adapter_id()) {
                return Ok(());
            }
        }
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
        let prior = post.lock_recover().chat.process_state.flatten();
        if !self.guard_queue_write(chat_id, post, session.as_ref(), &input) {
            self.set_working(post, &now_iso8601());
        }
        let held_queue = holds_turn_queue(session.adapter_id());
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
        let result = super::maintenance_queue_payload::dispatch(session, &input).await;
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
