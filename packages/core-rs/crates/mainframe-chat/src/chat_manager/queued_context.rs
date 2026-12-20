//! The sender's private context for a prompt Mainframe's own queue holds. It
//! stays in memory, bound to one queue row, and goes when that row does; the
//! row itself stores only that it needs one.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use mainframe_adapter_api::AdapterError;
use mainframe_db::idle_compaction_queue::QueuedInput;
use mainframe_types::sync::LockExt as _;
use mainframe_types::turn_context::TurnContext;

use super::ChatManager;

const LOST: &str = "Mainframe restarted while this message waited, so the private context it was \
                    sent with is gone. It was not sent. Take it back and send it again.";

/// Held contexts by chat id and queue row uuid.
#[derive(Default)]
pub(crate) struct QueuedContexts(Mutex<HashMap<(String, String), TurnContext>>);

impl QueuedContexts {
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
    /// What a queued row that needs its sender's context sends, its context
    /// read in; `None` for any other row, which sends what it stored.
    pub(super) fn queued_turn_text(
        &self,
        chat_id: &str,
        input: &QueuedInput,
    ) -> Result<Option<String>, AdapterError> {
        if !input.private_context || input.command.is_some() {
            return Ok(None);
        }
        let context = self
            .shared
            .queued_contexts
            .get(chat_id, &input.uuid)
            .ok_or_else(|| AdapterError::DeliveryRejected(LOST.to_owned()))?;
        let preamble = self
            .turn_preamble(chat_id, Some(&context))
            .map_err(|error| AdapterError::DeliveryRejected(error.to_string()))?;
        Ok(Some(preamble.apply(input.prepared_text.clone())))
    }
}
