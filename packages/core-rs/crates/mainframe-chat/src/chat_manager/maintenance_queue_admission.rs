use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_types::sync::LockExt as _;
use mainframe_types::turn_context::TurnContext;

impl ChatManager {
    pub(super) fn held_queue_turn_running(&self, chat_id: &str) -> bool {
        self.get_active(chat_id).is_some_and(|cell| {
            let active = cell.lock_recover();
            active
                .session
                .as_ref()
                .is_some_and(|session| self.shared.holds_turn_queue(session.adapter_id()))
                && is_working(&active.chat)
        })
    }

    /// Whether a running turn holds a message back. A sub-agent that outlives
    /// the turn marks the chat working too, and a steer does not wait for it.
    pub(super) fn turn_holds(&self, chat_id: &str, steered: bool) -> bool {
        self.held_queue_turn_running(chat_id)
            && !(steered
                && self
                    .get_session_for_chat(chat_id)
                    .is_some_and(|session| session.turn_quiescence() == InputQuiescence::Quiet))
    }

    /// Whether the session takes no input at all, a steer included.
    pub(super) fn input_gated(&self, chat_id: &str) -> bool {
        self.shared.maintenance.active(chat_id)
            || self
                .get_session_for_chat(chat_id)
                .is_some_and(|session| !session.ready_for_input())
    }

    /// Whether maintenance owns the chat's input right now, so a message has to
    /// wait its turn behind it.
    pub(super) fn input_reserved(&self, chat_id: &str) -> Result<bool, SendError> {
        Ok(self.input_gated(chat_id)
            || !self.provider_quiescent(chat_id)
            || self
                .shared
                .deps
                .idle_queue_list(chat_id)?
                .iter()
                .any(|input| self.shared.participates_in_dispatch(chat_id, input)))
    }

    /// Whether a message has to wait with no turn running.
    fn must_wait(&self, chat_id: &str, steered: bool) -> Result<bool, SendError> {
        if steered {
            return Ok(self.input_gated(chat_id));
        }
        self.input_reserved(chat_id)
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
        let running = self.turn_holds(chat_id, message.steered);
        if !running && !self.must_wait(chat_id, message.steered)? {
            return Ok(None);
        }
        if message.unheld {
            return Err(SendError::NotIdle);
        }
        if message.references_file() {
            self.turn_preamble(chat_id, TurnSource::Client(message.context))?;
            return Err(SendError::ReferenceNotHeld);
        }
        let grant_epoch = self.queue_admission().await?;
        self.end_pause_before_queueing_prompt(chat_id).await;
        let queued_id = self
            .enqueue_input_as(
                chat_id,
                content,
                attachment_ids,
                invocation.cloned(),
                message,
                grant_epoch,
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
        self.enqueue_input_as(chat_id, content, attachment_ids, invocation, message, None)
            .await
    }

    async fn enqueue_input_as(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        invocation: Option<Invocation>,
        typed: NewMessage<'_>,
        grant_epoch: Option<u64>,
    ) -> Result<String, SendError> {
        // A built-in never reads the sender's context, queued or not.
        let context = typed
            .context
            .filter(|_| !matches!(invocation, Some(Invocation::Builtin(_))));
        let preamble = self.turn_preamble(chat_id, TurnSource::Client(context))?;
        let outgoing = self
            .prepare_typed(chat_id, content, attachment_ids, typed.blocks)
            .await;
        let mut input = self.build_maintenance_input(
            chat_id,
            content,
            attachment_ids,
            invocation,
            outgoing,
            typed.id,
        );
        input.grant_epoch = grant_epoch;
        input.private_context = preamble.private;
        input.steered = typed.steered;
        let message = input.message.clone();
        let uuid = input.uuid.clone();
        self.hold_queued_context(
            chat_id,
            &uuid,
            context.filter(|c| preamble.private || c.spoken),
        );
        if let Err(error) = self.shared.deps.idle_queue_put(chat_id, &input) {
            self.shared.queued_contexts.forget(chat_id, &uuid);
            return Err(error.into());
        }
        if input.steered {
            self.shared.release_past_pause(chat_id, &uuid);
        }
        self.shared
            .messages
            .lock_recover()
            .append(chat_id, message.clone());
        self.push_queued_ref(input.queued_ref(chat_id));
        self.event_handler.emit_display(chat_id);
        Ok(message.id)
    }

    /// Binds `context` to the queue row `uuid`, replacing whatever an earlier
    /// row under that uuid held, and drops contexts of rows gone meanwhile.
    fn hold_queued_context(&self, chat_id: &str, uuid: &str, context: Option<&TurnContext>) {
        let contexts = &self.shared.queued_contexts;
        let Some(context) = context else {
            contexts.forget(chat_id, uuid);
            return;
        };
        if let Ok(rows) = self.shared.deps.idle_queue_list(chat_id) {
            contexts.keep_rows(chat_id, &rows);
        }
        contexts.hold(chat_id, uuid, context.clone());
    }
}
