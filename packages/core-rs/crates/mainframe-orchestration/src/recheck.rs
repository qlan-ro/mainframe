//! Whether each held message may still be delivered, decided again when it is.

use crate::bot_access::BOT_TARGET;
use crate::errors::PortError;
use crate::outbox::{OutboxEntry, OutboxKind};
use crate::policy::check_ceiling;
use crate::ports::ChatView;
use crate::service::OrchestrationService;
use crate::state::{AgentMessageKind, wrap_agent_message};

/// A chat's held messages, by what may happen to them now.
#[derive(Default)]
pub(crate) struct Sorted {
    pub deliverable: Vec<OutboxEntry>,
    /// A check could not be read, so neither delivered nor dropped.
    pub unverified: Vec<OutboxEntry>,
    pub dropped_senders: Vec<String>,
}

impl OrchestrationService {
    /// Takes everything held for `target` and checks each queued `chat_send`
    /// again: either chat's mode may have changed since it was sent, and the
    /// target may have become a bot's conversation. Task results and notices
    /// always pass: neither drives the target.
    pub(crate) async fn recheck_held(&self, target: &ChatView, results_only: bool) -> Sorted {
        let mut sorted = Sorted::default();
        let entries = if results_only {
            self.outbox.take_task_results_for(&target.id)
        } else {
            self.outbox.take_ready_for(&target.id)
        };
        for entry in entries {
            let refusal = match entry.kind {
                OutboxKind::Send => self.send_refusal(&entry.from_chat_id, target).await,
                OutboxKind::TaskResult { .. } | OutboxKind::Notice => Ok(None),
            };
            match refusal {
                Ok(None) => sorted.deliverable.push(entry),
                Ok(Some(reason)) => {
                    tracing::warn!(
                        chat_id = target.id,
                        from_chat_id = entry.from_chat_id,
                        entry_id = entry.entry_id,
                        reason,
                        "queued chat_send dropped at delivery time"
                    );
                    self.notify_send_dropped(&target.id, &entry, reason);
                    sorted.dropped_senders.push(entry.from_chat_id);
                }
                Err(err) => {
                    tracing::warn!(
                        chat_id = target.id,
                        from_chat_id = entry.from_chat_id,
                        error = %err,
                        "failed to check a held message; keeping the message"
                    );
                    sorted.unverified.push(entry);
                }
            }
        }
        sorted
    }

    /// Why `sender_id` may no longer reach `target`, read fresh at delivery
    /// time. A sender that is gone cannot be verified, so it is refused
    /// rather than assumed safe.
    async fn send_refusal(
        &self,
        sender_id: &str,
        target: &ChatView,
    ) -> Result<Option<&'static str>, PortError> {
        if self.is_bot(&target.id).await? {
            return Ok(Some(BOT_TARGET));
        }
        let sender = self.port.chat(sender_id).await?;
        let passes =
            sender.is_some_and(|s| check_ceiling(&s.privileges(), &target.privileges()).is_ok());
        Ok((!passes)
            .then_some("Its permission mode changed and no longer allows this chat to reach it."))
    }

    /// Reports a dropped queued `Send` back to its sender, as a `Notice`
    /// entry: it rides the same outbox (delivered next time the sender goes
    /// idle), but is never itself checked again. It reports on a `Send`, it
    /// is not one.
    fn notify_send_dropped(&self, target_chat_id: &str, entry: &OutboxEntry, reason: &str) {
        let note = format!("Your queued message to {target_chat_id} was not delivered. {reason}");
        let body = wrap_agent_message(target_chat_id, AgentMessageKind::Dropped, &note);
        self.outbox.push(
            &entry.from_chat_id,
            target_chat_id,
            OutboxKind::Notice,
            body,
            &note,
        );
    }
}
