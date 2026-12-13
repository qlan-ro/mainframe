//! A prompt sent under an id chosen before it is stored, so its sender can
//! wait for the message to be inserted into the transcript (ACP's
//! `session/prompt`) instead of trusting that the send returned.

use super::*;
use crate::message_cache::{PromptPhase, PromptWatch};
use mainframe_types::sync::LockExt as _;

/// How a prompt reaches a chat whose agent is busy.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PromptRoute {
    /// Waits for the running turn, then starts its own.
    Hold,
    /// Joins the running turn, and is held when there is none to join.
    Steer,
    /// Joins the running turn, or is refused.
    SteerOnly,
}

pub struct PromptSubmission {
    pub text: String,
    pub attachment_ids: Option<Vec<String>>,
    /// Always held: a built-in's text is replaced, and a runtime loads a
    /// skill only when a turn starts.
    pub invocation: Option<Invocation>,
    pub route: PromptRoute,
    /// The id the message takes; minted when absent.
    pub message_id: Option<String>,
}

/// Where a submitted prompt's message stands.
pub enum PromptAdmission {
    /// In the transcript under this id.
    Inserted(String),
    /// Stored under this id, not inserted yet.
    Held(String, PromptWatch),
}

impl ChatManager {
    /// Sends `submission` to `chat_id`. A message that reached the transcript
    /// is never reported as an error, whatever the send returned afterwards.
    pub async fn submit_prompt(
        &self,
        chat_id: &str,
        submission: PromptSubmission,
    ) -> Result<PromptAdmission, SendError> {
        let id = (submission.message_id.clone()).unwrap_or_else(|| nanoid::nanoid!());
        let watch = self
            .shared
            .messages
            .lock_recover()
            .watch_prompt(chat_id, &id);
        let sent = self.route_prompt(chat_id, &submission, &id).await;
        match (watch.phase(), sent) {
            (PromptPhase::Inserted, _) => Ok(PromptAdmission::Inserted(id)),
            (_, Ok(())) => Ok(PromptAdmission::Held(id, watch)),
            (_, Err(error)) => {
                self.shared
                    .messages
                    .lock_recover()
                    .drop_prompt(chat_id, &id);
                Err(error)
            }
        }
    }

    /// Where `message_id` stands once the chat's history is loaded; `None`
    /// when its transcript has no such message.
    pub async fn prompt_status(
        &self,
        chat_id: &str,
        message_id: &str,
    ) -> Result<Option<PromptAdmission>, SendError> {
        self.try_get_messages(chat_id, false).await?;
        let mut messages = self.shared.messages.lock_recover();
        Ok(match messages.prompt_phase(chat_id, message_id) {
            None => None,
            Some(PromptPhase::Inserted) => Some(PromptAdmission::Inserted(message_id.to_owned())),
            Some(_) => {
                let watch = messages.watch_prompt(chat_id, message_id);
                Some(PromptAdmission::Held(message_id.to_owned(), watch))
            }
        })
    }

    /// Takes back a held prompt. Its watch reads `Removed` once it is out;
    /// one that went out, or may have, is left to be inserted.
    pub async fn withdraw_prompt(&self, chat_id: &str, message_id: &str) -> Result<(), SendError> {
        if self
            .cancel_queued_message_outcome(chat_id, message_id)
            .await?
            == QueuedCancel::NotFound
        {
            self.shared
                .messages
                .lock_recover()
                .drop_prompt(chat_id, message_id);
        }
        Ok(())
    }

    async fn route_prompt(
        &self,
        chat_id: &str,
        submission: &PromptSubmission,
        id: &str,
    ) -> Result<(), SendError> {
        let text = submission.text.as_str();
        let attachments = submission.attachment_ids.as_deref();
        if submission.invocation.is_none() && submission.route != PromptRoute::Hold {
            let delivery = Delivery::Steer { id: Some(id) };
            match self.steer_with(chat_id, text, attachments, delivery).await {
                Ok(()) => return Ok(()),
                // Only a steer that never reached the agent may go out again.
                Err(error)
                    if submission.route == PromptRoute::SteerOnly || !error.never_delivered() =>
                {
                    return Err(error);
                }
                Err(_) => {}
            }
        }
        let invocation = submission.invocation.clone();
        self.send_turn(chat_id, text, attachments, invocation, false, Some(id))
            .await
            .map(|_| ())
    }
}

#[cfg(test)]
#[path = "prompt_submit_tests.rs"]
mod tests;
