//! Whether each held message may still be delivered, decided again when it is.

use mainframe_types::message_markers::unwrap_agent_message;
use serde_json::json;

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
                    self.notify_send_dropped(target, &entry, reason);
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
        Ok((!passes).then_some(
            "Its permission mode changed and no longer allows this session to reach it.",
        ))
    }

    /// Reports a dropped queued `Send` back to its sender, as a `Notice`
    /// entry: it rides the same outbox (delivered next time the sender goes
    /// idle), but is never itself checked again. It reports on a `Send`, it
    /// is not one. The body is `{reason, unsent}`, so the reader can send the
    /// text again.
    fn notify_send_dropped(&self, target: &ChatView, entry: &OutboxEntry, reason: &str) {
        let note = format!(
            "Your queued message to {} was not delivered. {reason}",
            chat_name(target)
        );
        let unsent = unwrap_agent_message(&entry.body);
        // A tag inside the text would be read as one of the message's own.
        let dropped = json!({ "reason": note, "unsent": unsent })
            .to_string()
            .replace('<', "\\u003c");
        let body = wrap_agent_message(&target.id, AgentMessageKind::Dropped, &dropped);
        self.outbox.push(
            &entry.from_chat_id,
            &target.id,
            OutboxKind::Notice,
            body,
            &note,
        );
    }
}

/// Without angle brackets: a title must not close the message's own tag.
fn chat_name(chat: &ChatView) -> String {
    let title = chat.title.as_deref().unwrap_or_default();
    let words = title.replace(['<', '>'], " ");
    let name = words.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        "an untitled session".to_string()
    } else {
        format!("“{name}”")
    }
}
