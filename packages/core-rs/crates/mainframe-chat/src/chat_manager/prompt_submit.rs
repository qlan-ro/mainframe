//! A prompt sent under an id chosen before it is stored, so its sender can
//! wait for the message to be inserted into the transcript (ACP's
//! `session/prompt`) instead of trusting that the send returned.

use super::queued_message_actions::Removal;
use super::*;
use crate::message_cache::{PromptPhase, PromptWatch};
use mainframe_types::sync::LockExt as _;
use mainframe_types::turn_context::TurnContext;

/// How a prompt reaches a chat whose agent is busy.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PromptRoute {
    /// Waits for the running turn, then starts its own.
    Hold,
    /// Starts its own turn now, or is refused.
    Now,
    /// Joins the running turn, or starts one past the queue.
    Steer,
    /// Joins the running turn, or is refused.
    SteerOnly,
}

pub struct PromptSubmission {
    /// What the agent reads.
    pub text: String,
    /// What the user message shows: the typed text and resource links, in
    /// order. Nothing here is fetched.
    pub content: Vec<LeafContent>,
    pub attachment_ids: Option<Vec<String>>,
    /// Never joins a running turn: a built-in's reply is wrapped for a turn
    /// of its own, and a runtime loads a skill only when a turn starts.
    /// `Steer` holds it and `SteerOnly` refuses it.
    pub invocation: Option<Invocation>,
    pub route: PromptRoute,
    /// The id the message takes; minted when absent.
    pub message_id: Option<String>,
    /// The worker holds this turn’s private context in memory while it waits.
    pub turn_context: Option<TurnContext>,
    /// The agent can read to answer it, and change nothing.
    pub read_only: bool,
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
        mut submission: PromptSubmission,
    ) -> Result<PromptAdmission, SendError> {
        self.keep_specialists(chat_id, &mut submission.turn_context);
        // Before the send: the turn it starts may ask at once.
        self.shared.orchestration.person_message(chat_id);
        let waits = self.shared.credential_waits.get();
        let env_keys = waits.map_or_else(Vec::new, |waits| waits.env_keys_of(chat_id));
        let id = (submission.message_id.clone()).unwrap_or_else(|| nanoid::nanoid!());
        let mut watch = self.watch(chat_id, &id);
        let sent = self
            .route_prompt(chat_id, &submission, &id, &mut watch)
            .await;
        let phase = watch.phase();
        let admitted = phase == PromptPhase::Inserted || sent.is_ok();
        if let Some(waits) = waits.filter(|_| admitted) {
            waits.withdraw_env_keys(chat_id, &env_keys);
        }
        match (phase, sent) {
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
            Some(PromptPhase::Inserted) => {
                drop(messages);
                // The daemon may have stopped between inserting it and starting the task.
                self.shared.message_inserted(chat_id);
                Some(PromptAdmission::Inserted(message_id.to_owned()))
            }
            Some(_) => {
                let watch = messages.watch_prompt(chat_id, message_id);
                Some(PromptAdmission::Held(message_id.to_owned(), watch))
            }
        })
    }

    /// Takes back a held prompt. Once it is out its watch reads `Withdrawn`,
    /// with what the queue last held, edits from any device included; one
    /// that went out, or may have, is left to be inserted.
    pub async fn withdraw_prompt(&self, chat_id: &str, message_id: &str) -> Result<(), SendError> {
        if self
            .take_back_queued(chat_id, message_id, Removal::Withdrawn)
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

    /// The context without the specialists it named, which this chat's coordinator keeps.
    fn keep_specialists(&self, chat_id: &str, context: &mut Option<TurnContext>) {
        let named = context.as_mut().and_then(|c| c.remote_specialists.take());
        if context.as_ref().is_some_and(TurnContext::is_empty) {
            *context = None;
        }
        let kept = named.map(|bots| self.shared.deps.keep_remote_specialists(chat_id, &bots));
        if let Some(Err(error)) = kept {
            tracing::warn!(chat_id, %error, "could not keep the specialists on other workers");
        }
    }

    fn watch(&self, chat_id: &str, id: &str) -> PromptWatch {
        self.shared
            .messages
            .lock_recover()
            .watch_prompt(chat_id, id)
    }

    async fn route_prompt(
        &self,
        chat_id: &str,
        submission: &PromptSubmission,
        id: &str,
        watch: &mut PromptWatch,
    ) -> Result<(), SendError> {
        let text = submission.text.as_str();
        let attachments = submission.attachment_ids.as_deref();
        let mut message = NewMessage {
            id: Some(id),
            blocks: Some(&submission.content),
            context: submission.turn_context.as_ref(),
            unheld: submission.route == PromptRoute::Now,
            read_only: submission.read_only,
            steered: false,
        };
        self.check_read_only(chat_id, submission.read_only)?;
        match (submission.route, &submission.invocation) {
            (PromptRoute::Hold | PromptRoute::Now, _) | (PromptRoute::Steer, Some(_)) => {}
            (PromptRoute::SteerOnly, Some(_)) => return Err(SendError::CommandNotSteerable),
            (PromptRoute::SteerOnly, None) => {
                let delivery = Delivery::Steer(message);
                return self.steer_with(chat_id, text, attachments, delivery).await;
            }
            (PromptRoute::Steer, None) => {
                let joined = self.join_turn(chat_id, text, attachments, message);
                let Some(unjoined) = joined.await? else {
                    return Ok(());
                };
                message = unjoined;
                // An exit while it was written may have settled the steer's watch.
                *watch = self.watch(chat_id, id);
            }
        }
        let invocation = submission.invocation.clone();
        self.send_turn(chat_id, text, attachments, invocation, false, message)
            .await
            .map(|_| ())
    }
}

#[cfg(test)]
#[path = "prompt_submit_tests.rs"]
pub(super) mod tests;

#[cfg(test)]
#[path = "prompt_submit_command_tests.rs"]
mod command_tests;

#[cfg(test)]
#[path = "prompt_submit_exit_tests.rs"]
mod exit_tests;

#[cfg(test)]
#[path = "prompt_submit_reference_tests.rs"]
mod reference_tests;

#[cfg(test)]
#[path = "prompt_submit_context_tests.rs"]
mod context_tests;

#[cfg(test)]
#[path = "prompt_submit_spoken_tests.rs"]
mod spoken_tests;
