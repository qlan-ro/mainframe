//! The sender's private context for a prompt Mainframe's own queue holds. It
//! stays in memory, bound to one queue row, and goes when that row does; the
//! row itself stores only that it needs one.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use mainframe_adapter_api::AdapterError;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::sync::LockExt as _;
use mainframe_types::turn_context::TurnContext;

use super::{ChatManager, TurnSource};

const LOST: &str = "The worker restarted and lost the private instructions. Copy the message, then remove the queued original before sending.";

#[derive(Default)]
pub(crate) struct QueuedContexts(Mutex<HashMap<(String, String), TurnContext>>);

impl QueuedContexts {
    pub(super) fn delivery_label(&self, chat_id: &str, input: &QueuedInput) -> Option<String> {
        if input.delivery != DeliveryState::Unconfirmed
            && input.private_context
            && input.command.is_none()
            && self.get(chat_id, &input.uuid).is_none()
        {
            return Some("context-lost".to_owned());
        }
        input.delivery.recovery_label()
    }

    pub(crate) fn hold(&self, chat_id: &str, uuid: &str, context: TurnContext) {
        let key = (chat_id.to_owned(), uuid.to_owned());
        self.0.lock_recover().insert(key, context);
    }

    pub(crate) fn get(&self, chat_id: &str, uuid: &str) -> Option<TurnContext> {
        let key = (chat_id.to_owned(), uuid.to_owned());
        self.0.lock_recover().get(&key).cloned()
    }

    pub(crate) fn forget(&self, chat_id: &str, uuid: &str) {
        let key = (chat_id.to_owned(), uuid.to_owned());
        self.0.lock_recover().remove(&key);
    }

    pub(crate) fn forget_chat(&self, chat_id: &str) {
        self.0.lock_recover().retain(|(chat, _), _| chat != chat_id);
    }

    /// Drops what no row of `chat_id` in `rows` holds any more.
    pub(crate) fn keep_rows(&self, chat_id: &str, rows: &[QueuedInput]) {
        let live: HashSet<&str> = rows.iter().map(|row| row.uuid.as_str()).collect();
        self.0
            .lock_recover()
            .retain(|(chat, uuid), _| chat != chat_id || live.contains(uuid.as_str()));
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.0.lock_recover().len()
    }
}

impl ChatManager {
    /// What the provider gets for a queued row, which stores only the attached
    /// files and the typed text.
    pub(super) fn queued_turn_text(
        &self,
        chat_id: &str,
        input: &QueuedInput,
    ) -> Result<String, AdapterError> {
        if input.command.is_some() {
            return Ok(input.prepared_text.clone());
        }
        let text = self.with_files(chat_id, &input.text_prefix, &input.content);
        let context = self.shared.queued_contexts.get(chat_id, &input.uuid);
        if input.private_context && context.is_none() {
            return if self.runs_as_command(chat_id, &text) {
                Ok(text)
            } else {
                Err(AdapterError::DeliveryRejected(LOST.to_owned()))
            };
        }
        let source = match input.task_result_title() {
            Some(_) => TurnSource::TaskResult,
            None => TurnSource::Client(context.as_ref()),
        };
        let preamble = self
            .turn_preamble(chat_id, source)
            .map_err(|error| AdapterError::DeliveryRejected(error.to_string()))?;
        if input.private_context && !preamble.private {
            return Err(AdapterError::DeliveryRejected(
                "This session can no longer use the queued message’s private instructions.".into(),
            ));
        }
        Ok(self.preface(chat_id, &preamble, text))
    }
}
