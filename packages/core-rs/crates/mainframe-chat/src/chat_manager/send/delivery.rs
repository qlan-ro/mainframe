use super::*;

/// What the session list says about a chat, taken before a send changes it.
pub(in crate::chat_manager) struct PriorState {
    process_state: Option<ProcessState>,
    failed_at: Option<String>,
    failure_reason: Option<String>,
    stopped_by: Option<mainframe_types::stopped::StoppedBy>,
}

impl PriorState {
    pub(in crate::chat_manager) fn of(post: &Mutex<ActiveChat>) -> Self {
        let guard = post.lock_recover();
        Self {
            process_state: guard.chat.process_state.flatten(),
            failed_at: guard.chat.failed_at.clone(),
            failure_reason: guard.chat.failure_reason.clone(),
            stopped_by: guard.chat.stopped_by.clone(),
        }
    }
}

pub(super) struct PendingMessage<'a> {
    pub(super) chat_id: &'a str,
    pub(super) content: &'a str,
    pub(super) attachment_ids: Option<&'a [String]>,
    pub(super) message: ChatMessage,
    pub(super) message_uuid: String,
    pub(super) is_queued: bool,
    pub(super) task_result: bool,
    pub(super) text: String,
    pub(super) images: Vec<ImageInput>,
}

impl ChatManager {
    /// The adapter refused a turn before it started (for example Codex
    /// rejecting `thread/resume` for a thread archived outside Mainframe).
    /// No result will ever arrive to clear the working state `set_working`
    /// stamped, so restore the state the chat had before the send. Drop the
    /// stored message too: the caller's error is what the client shows, as a
    /// failed optimistic send it can retry, and a stored copy would duplicate it.
    pub(in crate::chat_manager) fn roll_back_refused_turn(
        &self,
        post: &Arc<Mutex<ActiveChat>>,
        chat_id: &str,
        message: &ChatMessage,
        prior: PriorState,
        err: &mainframe_adapter_api::AdapterError,
    ) {
        tracing::warn!(chat_id, error = %err, "adapter refused the turn");
        self.shared
            .messages
            .lock_recover()
            .remove_by_id(chat_id, &message.id);
        self.event_handler.emit_display(chat_id);
        let update = self.shared.prepare_live_update(
            chat_id,
            &ChatPatch {
                failed_at: Some(prior.failed_at.clone()),
                failure_reason: Some(prior.failure_reason.clone()),
                stopped_by: Some(prior.stopped_by.clone()),
                process_state: Some(prior.process_state),
                ..Default::default()
            },
        );
        let chat = {
            let mut guard = post.lock_recover();
            guard.chat.failed_at = prior.failed_at;
            guard.chat.failure_reason = prior.failure_reason;
            guard.chat.stopped_by = prior.stopped_by;
            guard.chat.process_state = Some(prior.process_state);
            guard.chat.clone()
        };
        update.emit(chat, None);
    }

    pub(super) async fn deliver_turn(
        &self,
        post: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        pending: PendingMessage<'_>,
        skill: Option<&mainframe_types::skill::SkillInvocation>,
    ) -> Result<Option<String>, SendError> {
        let PendingMessage {
            chat_id,
            content,
            attachment_ids,
            message,
            message_uuid,
            is_queued,
            text,
            task_result: _,
            images,
        } = pending;
        self.record_message_context(post, chat_id, content);
        let prior = PriorState::of(post);
        self.set_working(post, &now_iso8601());
        let uuid = Some(message_uuid.clone());
        if is_queued {
            self.record_queued_ref(
                chat_id,
                &message,
                message_uuid.clone(),
                content,
                attachment_ids,
            );
        }
        let sent = match skill {
            Some(skill) => session.send_skill_message(text, images, skill.clone(), uuid),
            None => session.send_message(text, images, uuid),
        };
        if let Err(err) = sent.await {
            if is_queued {
                self.remove_queued_ref(chat_id, &message_uuid);
            }
            self.roll_back_refused_turn(post, chat_id, &message, prior, &err);
            return Err(err.into());
        }
        if is_queued {
            return Ok(Some(message.id));
        }
        self.reveal_send(chat_id, &message.id);
        self.event_handler
            .notify_chat_surface(self.shared.turn_started_event(chat_id));
        Ok(None)
    }

    pub(super) async fn deliver_steer(
        &self,
        post: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        pending: PendingMessage<'_>,
    ) -> Result<(), SendError> {
        let PendingMessage {
            chat_id,
            content,
            attachment_ids,
            message,
            message_uuid,
            is_queued,
            task_result,
            text,
            images,
        } = pending;
        // Claude's steer is also a queued send when replay-ack
        // applies (`queued_message_metadata`): the running
        // transition is reported once, on the ack, not here too.
        if is_queued {
            self.record_queued_ref(
                chat_id,
                &message,
                message_uuid.clone(),
                content,
                attachment_ids,
            );
        }
        let uuid = Some(message_uuid.clone());
        let send = if task_result {
            session.steer_task_result(text, images, uuid)
        } else {
            session.steer(text, images, uuid)
        };
        if let Err(err) = send.await {
            if is_queued {
                self.remove_queued_ref(chat_id, &message_uuid);
            }
            self.shared
                .messages
                .lock_recover()
                .remove_by_id(chat_id, &message.id);
            self.event_handler.emit_display(chat_id);
            return Err(err.into());
        }
        self.record_message_context(post, chat_id, content);
        if !is_queued {
            self.reveal_send(chat_id, &message.id);
            self.event_handler
                .notify_chat_surface(self.shared.turn_started_event(chat_id));
        }
        Ok(())
    }

    pub(in crate::chat_manager) fn record_message_context(
        &self,
        post: &Arc<Mutex<ActiveChat>>,
        chat_id: &str,
        content: &str,
    ) {
        if self.shared.best_effort(
            chat_id,
            self.shared
                .deps
                .extract_mentions_from_text(chat_id, content),
            false,
        ) {
            self.emit(DaemonEvent::ContextUpdated {
                chat_id: chat_id.to_string(),
                file_paths: None,
            });
        }
        self.assign_initial_title(post, chat_id, content);
    }
}
