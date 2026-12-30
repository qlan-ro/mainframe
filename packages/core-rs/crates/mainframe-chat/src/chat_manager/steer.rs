//! Steering: a message the agent gets at once, past Mainframe's queue. It is
//! folded into the running turn, or starts one when only background agents run.
use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Hands `content` to the agent at once: into the running turn, or as a
    /// turn of its own when there is none. `true` when it had to be queued.
    pub async fn steer_message(&self, chat_id: &str, content: &str) -> Result<bool, SendError> {
        let message = NewMessage::default();
        let Some(message) = self.join_turn(chat_id, content, None, message).await? else {
            return Ok(false);
        };
        let queued = self
            .send_turn(chat_id, content, None, None, false, message)
            .await?;
        Ok(queued.is_some())
    }

    /// Steers `message` into the running turn. When it could not join one and
    /// never reached the agent, returns it for `send_turn`.
    pub(super) async fn join_turn<'a>(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        message: NewMessage<'a>,
    ) -> Result<Option<NewMessage<'a>>, SendError> {
        let delivery = Delivery::Steer(message);
        let sent = self.steer_with(chat_id, content, attachment_ids, delivery);
        match sent.await {
            Ok(()) => Ok(None),
            Err(error) if error.never_delivered() => {
                let steered = !matches!(error, SendError::SteerUnsupported(_));
                Ok(Some(NewMessage { steered, ..message }))
            }
            Err(error) => Err(error),
        }
    }

    /// Steers `content` as the provider input `input_id`, for a delivery that
    /// must settle exactly once. Claude and Codex only hold the message until
    /// the running step ends; their receipt is the echo of `input_id`, read
    /// later through [`Self::steer_receipt`]. For any other adapter, taking
    /// the steer is the receipt.
    pub async fn steer_task_input(
        &self,
        chat_id: &str,
        content: &str,
        input_id: &str,
    ) -> Result<SteerHandoff, SendError> {
        // A steer into a running turn is a queued line wherever the CLI
        // acknowledges input by echoing it (`queued_message_metadata`).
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
        // The same gates an ordinary send passes: it must not race an offload, a turn
        // being started, or reach a session that is being interrupted.
        let _send_guard = self.lifecycle.begin_send(chat_id).await;
        let _input = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        self.refuse_while_restarting()?;
        self.refuse_if_read_only(chat_id)?;
        self.lifecycle.wait_for_interrupt(chat_id).await;
        let session = self.get_session_for_chat(chat_id);
        if session.is_some_and(|session| !session.supports_steer()) {
            return Err(SendError::SteerUnsupported(chat_id.to_string()));
        }
        if self.input_gated(chat_id) {
            return Err(SendError::NoActiveTurn(chat_id.to_string()));
        }
        let (post, session) = self.require_live_session(chat_id)?;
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

#[cfg(any(test, feature = "test-support"))]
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

#[cfg(test)]
#[path = "steer_tests.rs"]
mod tests;
