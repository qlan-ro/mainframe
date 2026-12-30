//! What the prompt lifecycle asks of the chat manager, and how a refused
//! prompt reads on the wire.

use std::sync::Arc;

use mainframe_acp::prompt::SlashInvocation;
use mainframe_adapter_api::AdapterError;
use mainframe_chat::chat_manager::{
    ChatManager, Invocation, PendingStop, PromptAdmission, PromptSubmission, SendError,
};
use mainframe_types::BoxFuture;
use mainframe_types::acp::extensions::{PromptFailure, PromptRemedy};
use mainframe_types::acp::jsonrpc::JsonRpcErrorObject;
use mainframe_types::adapter::InterruptOutcome;
use mainframe_types::time::now_iso8601;

use super::super::hub::FacadeHub;
use super::super::turn_end::TurnEnd;

pub trait PromptPort: Send + Sync {
    /// Whether `session` names a chat.
    fn knows(&self, session: &str) -> bool;

    /// Resolves once the session's new worktree is set up, or nobody waits
    /// for it; `None` when its prompts can go out now.
    fn held(&self, session: &str) -> Option<BoxFuture<'static, ()>>;

    fn submit<'a>(
        &'a self,
        session: &'a str,
        submission: PromptSubmission,
    ) -> BoxFuture<'a, Result<PromptAdmission, SendError>>;

    /// Where message `message_id` of `session` stands, when it exists.
    fn status<'a>(
        &'a self,
        session: &'a str,
        message_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<PromptAdmission>, SendError>>;

    /// Takes a held message back; one that went out, or may have, stays.
    fn withdraw<'a>(&'a self, session: &'a str, message_id: &'a str) -> BoxFuture<'a, ()>;

    /// Parks a held message nobody waits on: it stays queued as stopped and
    /// goes out only once the user resumes it.
    fn park<'a>(&'a self, session: &'a str, message_id: &'a str) -> BoxFuture<'a, ()>;

    /// Takes a parked message back for its sender's retry; `false` when it
    /// is no longer parked.
    fn reclaim<'a>(&'a self, session: &'a str, message_id: &'a str) -> BoxFuture<'a, bool>;

    /// Holds the session's queue for a Stop that just arrived, until dropped.
    fn pending_stop(&self, session: &str) -> Option<PendingStop>;

    /// Stops the foreground turn and reports forced or failed Stops through ACP notices.
    fn stop<'a>(&'a self, session: &'a str) -> BoxFuture<'a, ()>;
}

/// What a prompt's `/name` runs besides its text, looked up when the prompt
/// is admitted.
pub trait SlashResolver: Send + Sync {
    fn invocation<'a>(
        self: Arc<Self>,
        session: &'a str,
        slash: &'a SlashInvocation,
    ) -> BoxFuture<'a, Option<Invocation>>;
}

/// Sessions that list no commands: every prompt is text.
#[cfg(test)]
pub(crate) struct NoCommands;

#[cfg(test)]
impl SlashResolver for NoCommands {
    fn invocation<'a>(
        self: Arc<Self>,
        _: &'a str,
        _: &'a SlashInvocation,
    ) -> BoxFuture<'a, Option<Invocation>> {
        Box::pin(async { None })
    }
}

/// The daemon's chats, with the hub that reports their turns ending.
pub(super) struct ChatPort {
    pub(super) manager: Arc<ChatManager>,
    pub(super) hub: Arc<FacadeHub>,
}

impl PromptPort for ChatPort {
    fn knows(&self, session: &str) -> bool {
        self.manager.get_chat(session).is_some()
    }

    fn held(&self, session: &str) -> Option<BoxFuture<'static, ()>> {
        self.manager.worktree_setups().held(session)
    }

    fn submit<'a>(
        &'a self,
        session: &'a str,
        submission: PromptSubmission,
    ) -> BoxFuture<'a, Result<PromptAdmission, SendError>> {
        Box::pin(async move {
            let wrote_at = now_iso8601();
            let admitted = self.manager.submit_prompt(session, submission).await?;
            self.manager.person_wrote(session, &wrote_at);
            Ok(admitted)
        })
    }

    fn status<'a>(
        &'a self,
        session: &'a str,
        message_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<PromptAdmission>, SendError>> {
        Box::pin(self.manager.prompt_status(session, message_id))
    }

    fn withdraw<'a>(&'a self, session: &'a str, message_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            if let Err(error) = self.manager.withdraw_prompt(session, message_id).await {
                tracing::warn!(session_id = session, %error, "a held prompt was not taken back");
            }
        })
    }

    fn park<'a>(&'a self, session: &'a str, message_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            if let Err(error) = self.manager.park_prompt(session, message_id).await {
                tracing::warn!(session_id = session, %error, "a held prompt was not parked");
            }
        })
    }

    fn reclaim<'a>(&'a self, session: &'a str, message_id: &'a str) -> BoxFuture<'a, bool> {
        Box::pin(async move {
            let reclaimed = self.manager.reclaim_prompt(session, message_id).await;
            reclaimed.unwrap_or_else(|error| {
                tracing::warn!(session_id = session, %error, "a parked prompt was not taken back");
                false
            })
        })
    }

    fn pending_stop(&self, session: &str) -> Option<PendingStop> {
        Some(self.manager.pending_stop(session))
    }

    fn stop<'a>(&'a self, session: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            let end = TurnEnd::watch(&self.hub, &self.manager, session);
            let turn = self.hub.foreground_turn(session);
            match self.manager.stop_turn(session).await {
                Ok(outcome) => {
                    if outcome == InterruptOutcome::ForceStopped {
                        self.hub.report_forced_stop(session);
                    }
                    if !end.ended(&self.manager, session).await {
                        tracing::warn!(
                            session_id = session,
                            "a cancelled turn did not end in time"
                        );
                    }
                }
                Err(_) => {
                    tracing::warn!(session_id = session, "a Stop failed");
                    if end.running() && self.manager.is_chat_working(session) {
                        self.hub.report_failed_stop(session, &turn);
                    }
                }
            }
        })
    }
}

/// A refusal's error: its reason, plus whether the agent certainly did not
/// get the prompt and the remedy a client can offer.
pub(super) fn refusal(error: &SendError) -> JsonRpcErrorObject {
    let never_delivered = error.never_delivered();
    let reason = if never_delivered {
        error.to_string()
    } else {
        format!(
            "Could not confirm that the agent received this message ({error}). Check the conversation before sending it again."
        )
    };
    let archived = matches!(
        error,
        SendError::Adapter(AdapterError::NativeSessionArchived(_))
    );
    mainframe_acp::prompt::prompt_refused(PromptFailure {
        reason,
        remedy: archived.then_some(PromptRemedy::UnarchiveNativeSession),
        never_delivered,
    })
}

/// The refusal of a prompt the agent's process ended holding unread.
pub(super) fn unconfirmed() -> JsonRpcErrorObject {
    let ended = AdapterError::Message("the agent's process ended".into());
    refusal(&SendError::Adapter(ended))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refusal_says_whether_resending_could_deliver_the_prompt_twice() {
        let refused = [
            SendError::NotRunning("c1".into()),
            SendError::NoActiveTurn("c1".into()),
            SendError::HandoffTooLarge("Codex".into()),
            SendError::Adapter(AdapterError::DeliveryRejected("no such thread".into())),
        ];
        for error in refused {
            let data = refusal(&error).data.unwrap();
            assert_eq!(data["_mainframe.dev"]["neverDelivered"], true, "{error}");
        }
        let archived = SendError::Adapter(AdapterError::NativeSessionArchived("old".into()));
        let data = refusal(&archived).data.unwrap();
        assert_eq!(data["_mainframe.dev"]["remedy"], "unarchive_native_session");

        let unanswered = refusal(&SendError::Adapter(AdapterError::Message(
            "timed out".into(),
        )));
        assert_eq!(
            unanswered.code,
            mainframe_types::acp::prompt::PROMPT_REFUSED
        );
        assert!(
            unanswered.message.contains("Check the conversation"),
            "{}",
            unanswered.message
        );
        assert!(
            unanswered.data.unwrap()["_mainframe.dev"]
                .get("neverDelivered")
                .is_none()
        );
    }
}
