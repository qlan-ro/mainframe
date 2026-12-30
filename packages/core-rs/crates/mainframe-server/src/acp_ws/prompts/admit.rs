//! Admitting one submission. Under the connection's queue lock and then the
//! session's gate, both queued for as the prompt arrives, a keyed prompt
//! first looks for the message its key derives, then the prompt is sent. The
//! request waits for insertion after both are released, so a long hold never
//! blocks a Stop, a resume or a later prompt. A prompt that arrives while the
//! session's worktree is being set up keeps its place at the gate alone.

use std::sync::Arc;

use mainframe_acp::prompt::{ParsedPrompt, SubmissionId};
use mainframe_acp::rpc;
use mainframe_chat::chat_manager::{
    Invocation, PromptAdmission, PromptRoute, PromptSubmission, SendError,
};
use mainframe_chat::message_cache::PromptPhase;
use mainframe_types::BoxFuture;
use mainframe_types::acp::extensions::{PromptDelivery, PromptDraft, PromptWithdrawal};
use mainframe_types::chat::QueuedMessageRef;
use mainframe_types::sync::LockExt as _;
use sha2::{Digest, Sha256};
use tracing::error;

use super::super::facade_conn::{FacadeConnection, SessionLockWait};
use super::{Outcome, PromptDesk, SlashResolver};

impl PromptDesk {
    pub(super) fn admit(
        self: &Arc<Self>,
        id: SubmissionId,
        prompt: ParsedPrompt,
        connection: &Arc<FacadeConnection>,
        resolver: Arc<dyn SlashResolver>,
    ) {
        // Both queued here, on the socket loop, so a later close or Stop waits behind it.
        let turn = connection.enqueue_prompt_lock(&prompt.session_id);
        let entry = self.enter_gate(&prompt.session_id);
        let setup = self.port.held(&prompt.session_id);
        let desk = Arc::clone(self);
        tokio::spawn(async move {
            let session = prompt.session_id.clone();
            // Its own task, so a panic still answers every attempt waiting on it.
            let work = tokio::spawn({
                let desk = Arc::clone(&desk);
                async move { desk.run(id, prompt, (turn, entry, setup), resolver).await }
            });
            if let Err(panic) = work.await {
                error!(session_id = session, error = %panic, "session/prompt failed");
                let failure = rpc::internal_error("session method failed");
                desk.finish(&session, id, Outcome::Failed(failure));
            }
        });
    }

    async fn run(
        &self,
        id: SubmissionId,
        prompt: ParsedPrompt,
        (turn, entry, setup): (
            SessionLockWait,
            SessionLockWait,
            Option<BoxFuture<'static, ()>>,
        ),
        resolver: Arc<dyn SlashResolver>,
    ) {
        let session = prompt.session_id.as_str();
        let admission = {
            let turn = turn.guard().await;
            // Given up for a setup, which can last for minutes: a resume of this session needs it.
            let _turn = setup.is_none().then_some(turn);
            let _entered = entry.guard().await;
            if let Some(setup) = setup {
                tokio::select! {
                    () = setup => {}
                    () = self.until_withdrawn(session, id) => {}
                }
            }
            let invocation = match &prompt.slash {
                // A withdrawn prompt frees the gate instead of holding the Stop behind it.
                Some(slash) => tokio::select! {
                    found = resolver.invocation(session, slash) => found,
                    () = self.until_withdrawn(session, id) => None,
                },
                None => None,
            };
            // Past the gate and the lookup, so a withdrawal made while it waited still counts.
            let withdrawn = self.ledger.lock_recover().withdrawal(session, id);
            if let Some(reason) = withdrawn {
                return self.finish(session, id, Outcome::Withdrawn(reason, None));
            }
            if !self.port.knows(session) {
                let missing = rpc::session_not_found(session);
                return self.finish(session, id, Outcome::Failed(missing));
            }
            let entered = self.enter(&prompt, invocation).await;
            if let Ok((PromptAdmission::Held(message_id, _), found)) = &entered {
                self.held(session, id, message_id, *found).await;
            }
            entered.map(|(admission, _)| admission)
        };
        let outcome = match admission {
            Ok(PromptAdmission::Inserted(message_id)) => Outcome::Inserted(message_id),
            Ok(PromptAdmission::Held(held, watch)) => settled(held, watch.settled().await),
            Err(error) => Outcome::Failed(super::port::refusal(&error)),
        };
        self.finish(session, id, outcome);
    }

    async fn until_withdrawn(&self, session: &str, id: SubmissionId) {
        loop {
            let recorded = self.withdrawn.notified();
            if self.ledger.lock_recover().withdrawal(session, id).is_some() {
                return;
            }
            recorded.await;
        }
    }

    /// The prompt's admission, and whether it is a message its key found.
    async fn enter(
        &self,
        prompt: &ParsedPrompt,
        invocation: Option<Invocation>,
    ) -> Result<(PromptAdmission, bool), SendError> {
        let session = prompt.session_id.as_str();
        let key = prompt.idempotency_key.as_deref();
        let message_id = key.map(|key| keyed_message_id(session, key));
        if let Some(message_id) = &message_id
            && let Some(admission) = self.port.status(session, message_id).await?
        {
            return Ok((admission, true));
        }
        let submission = submission(prompt, invocation, message_id);
        let admission = self.port.submit(session, submission).await?;
        Ok((admission, false))
    }

    /// Admission holds `message_id`: a withdrawal asked for meanwhile is
    /// carried out, and a retry whose key `found` it parked by a Stop this
    /// desk did not record (a restart came between) takes it back, as that
    /// Stop would have for it.
    async fn held(&self, session: &str, id: SubmissionId, message_id: &str, found: bool) {
        let take = self.ledger.lock_recover().held(session, id, message_id);
        if let Some(take) = take {
            return self.take_back(session, message_id, take).await;
        }
        if found && self.port.reclaim(session, message_id).await {
            let cancel = PromptWithdrawal::SessionCancel;
            self.ledger.lock_recover().withdraw(session, id, cancel);
        }
    }
}

/// How a held prompt left the queue, or the agent holding it.
fn settled(message_id: String, phase: PromptPhase) -> Outcome {
    let removed = PromptWithdrawal::Removed;
    match phase {
        PromptPhase::Inserted => Outcome::Inserted(message_id),
        PromptPhase::Closed => Outcome::Withdrawn(PromptWithdrawal::Closed, None),
        PromptPhase::Withdrawn(queued) => Outcome::Withdrawn(removed, Some(draft(*queued))),
        PromptPhase::Held | PromptPhase::Removed => Outcome::Withdrawn(removed, None),
        PromptPhase::Unconfirmed => Outcome::Failed(super::port::unconfirmed()),
    }
}

fn draft(queued: QueuedMessageRef) -> PromptDraft {
    PromptDraft {
        content: queued.content,
        attachment_ids: queued.attachment_ids,
        message_id: queued.message_id,
        timestamp: queued.timestamp,
    }
}

fn submission(
    prompt: &ParsedPrompt,
    invocation: Option<Invocation>,
    message_id: Option<String>,
) -> PromptSubmission {
    let send = &prompt.send;
    PromptSubmission {
        text: prompt.text.clone(),
        content: prompt.content.clone(),
        attachment_ids: send.attachment_ids.clone(),
        invocation,
        route: match send.delivery.unwrap_or_default() {
            PromptDelivery::Hold => PromptRoute::Hold,
            PromptDelivery::Steer => PromptRoute::Steer,
            PromptDelivery::SteerOnly => PromptRoute::SteerOnly,
        },
        message_id,
        turn_context: send.turn_context.clone(),
        read_only: send.read_only,
    }
}

/// The id a keyed prompt's message takes, so a retry finds the message after
/// a restart. One-way, so the key never shows in the transcript.
pub(crate) fn keyed_message_id(session: &str, key: &str) -> String {
    let digest = Sha256::new()
        .chain_update(b"mainframe.acp.prompt\0")
        .chain_update(session.as_bytes())
        .chain_update(b"\0")
        .chain_update(key.as_bytes())
        .finalize();
    let mut bytes = [0u8; 16];
    bytes.copy_from_slice(&digest[..16]);
    bytes[6] = (bytes[6] & 0x0f) | 0x80;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    let part = |range: std::ops::Range<usize>| &hex[range];
    format!(
        "{}-{}-{}-{}-{}",
        part(0..8),
        part(8..12),
        part(12..16),
        part(16..20),
        part(20..32)
    )
}
