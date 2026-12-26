//! Steering: a message folded into a chat's running turn (the orchestration
//! MCP server's `chat_send` in `steer` mode). It is stored and displayed like
//! any other user message; only the adapter call differs.
use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Delivers `content` into `chat_id`'s active turn at the adapter's next
    /// safe boundary. Fails when the chat has no live, working session or its
    /// adapter cannot steer; the caller then queues instead.
    pub async fn steer_message(&self, chat_id: &str, content: &str) -> Result<(), SendError> {
        self.steer_with_attachments(chat_id, content, None).await
    }

    pub async fn steer_with_attachments(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
    ) -> Result<(), SendError> {
        let delivery = Delivery::Steer(NewMessage::default());
        self.steer_with(chat_id, content, attachment_ids, delivery)
            .await
    }

    /// Steers `content` as the provider input `input_id`, for a delivery that
    /// must settle exactly once. The adapter's acceptance is the provider's
    /// receipt when it answers the steer itself (Codex `turn/steer`). Claude
    /// only queues the line on stdin; its receipt is the replay of
    /// `input_id`, read later through [`Self::steer_receipt`].
    pub async fn steer_task_input(
        &self,
        chat_id: &str,
        content: &str,
        input_id: &str,
    ) -> Result<SteerHandoff, SendError> {
        // A steer into a running turn is a queued line wherever the CLI
        // acknowledges input by replaying it (`queued_message_metadata`).
        let replayed = self
            .get_session_for_chat(chat_id)
            .is_some_and(|session| session.supports_replay_ack());
        // Registered first: the replay can arrive before the steer returns.
        self.shared.expect_input_receipt(chat_id, input_id);
        let sent = self
            .steer_with(chat_id, content, None, Delivery::InputSteer(input_id))
            .await;
        if sent.is_err() || !replayed {
            self.shared.forget_input_receipt(chat_id, input_id);
        }
        sent?;
        Ok(if replayed {
            SteerHandoff::AwaitingReceipt
        } else {
            SteerHandoff::Consumed
        })
    }

    /// Where the provider stands on a steer [`Self::steer_task_input`] left
    /// awaiting its receipt.
    #[must_use]
    pub fn steer_receipt(&self, chat_id: &str, input_id: &str) -> InputReceipt {
        let alive = self
            .shared
            .active(chat_id)
            .is_some_and(|cell| cell.lock_recover().session.is_some());
        self.shared.input_receipt(chat_id, input_id, alive)
    }

    pub(super) async fn steer_with(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        delivery: Delivery<'_>,
    ) -> Result<(), SendError> {
        // The same gates an ordinary send passes: it must not race an offload, reach
        // a session that is being interrupted, or jump maintenance's queue.
        let _send_guard = self.lifecycle.begin_send(chat_id).await;
        self.refuse_while_restarting()?;
        self.refuse_if_read_only(chat_id)?;
        self.lifecycle.wait_for_interrupt(chat_id).await;
        if self.shared.maintenance.active(chat_id)
            || (!self.held_queue_turn_running(chat_id) && self.input_reserved(chat_id)?)
        {
            return Err(SendError::NoActiveTurn(chat_id.to_string()));
        }
        let (post, session) = self.require_live_session(chat_id)?;
        if !session.ready_for_input() {
            return Err(SendError::NoActiveTurn(chat_id.to_string()));
        }
        if !session.supports_steer() {
            return Err(SendError::SteerUnsupported(chat_id.to_string()));
        }
        let working = post.lock_recover().chat.process_state == Some(Some(ProcessState::Working));
        if !working {
            return Err(SendError::NoActiveTurn(chat_id.to_string()));
        }
        self.withdraw_move_request(chat_id)?;
        self.send_plain_text(&post, &session, chat_id, content, attachment_ids, delivery)
            .await?;
        info!(chat_id, "steer message sent");
        Ok(())
    }
}

#[cfg(feature = "test-support")]
impl ChatManager {
    pub async fn hold_result_queue(&self, chat_id: &str) -> impl Send + use<> {
        self.handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await
    }

    /// Holds `chat_id` in idle-compaction maintenance with the claim a real
    /// native compaction takes. Dropping the guard ends it and drains the
    /// queue it held, as the compaction's end does.
    pub fn hold_maintenance(&self, chat_id: &str) -> Option<Box<dyn Send>> {
        let claim = self.lifecycle.try_claim_maintenance(chat_id)?;
        Some(Box::new(claim))
    }
}
