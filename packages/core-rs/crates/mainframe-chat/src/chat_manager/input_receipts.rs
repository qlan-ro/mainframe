//! Provider receipts for steered inputs that must settle exactly once (a
//! delegated task's result). Claude takes a steer as a line on stdin and
//! replays its uuid when it reads it; until then the input can still be lost
//! with the subprocess. Each such input is registered here before the write
//! and marked when the provider's replay names it.

use mainframe_adapter_api::AdapterError;

use mainframe_types::chat::ChatMessageType;
use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;
use mainframe_types::sync::LockExt as _;

use super::*;

/// How a steer from [`ChatManager::steer_task_input`] reached the provider.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SteerHandoff {
    /// The provider answered the steer itself: it holds the input.
    Consumed,
    /// Written for the provider to read; its receipt is still to come.
    AwaitingReceipt,
}

/// Where the provider stands on an input awaiting its receipt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InputReceipt {
    /// The provider replayed the input: it took it.
    Consumed,
    /// Still queued for a live session.
    Pending,
    /// Gone without a receipt: the session exited, or the queued input was
    /// dropped. Only the provider's own transcript can tell whether it read
    /// the input first.
    Lost,
}

fn key(chat_id: &str, input_id: &str) -> String {
    format!("{chat_id}\u{0}{input_id}")
}

impl ChatShared {
    pub(crate) fn expect_input_receipt(&self, chat_id: &str, input_id: &str) {
        self.input_receipts.insert(key(chat_id, input_id), false);
    }

    pub(crate) fn forget_input_receipt(&self, chat_id: &str, input_id: &str) {
        self.input_receipts.remove(&key(chat_id, input_id));
    }

    /// The provider replayed `input_id`. True when a delivery awaited it.
    pub(crate) fn note_input_receipt(&self, chat_id: &str, input_id: &str) -> bool {
        match self.input_receipts.get_mut(&key(chat_id, input_id)) {
            Some(mut consumed) => {
                *consumed = true;
                true
            }
            None => false,
        }
    }

    /// The receipt of a registered input. A receipt is noted before its
    /// queued ref is removed (`SessionSinkImpl::handle_queued_processed`), so
    /// the second read, after the ref is seen gone, cannot miss one.
    pub(crate) fn input_receipt(&self, chat_id: &str, input_id: &str, alive: bool) -> InputReceipt {
        let key = key(chat_id, input_id);
        let consumed = || self.input_receipts.get(&key).map(|consumed| *consumed);
        match consumed() {
            None => return InputReceipt::Lost,
            Some(true) => {
                self.input_receipts.remove(&key);
                return InputReceipt::Consumed;
            }
            Some(false) => {}
        }
        let queued = self
            .queued_refs
            .lock_recover()
            .iter()
            .any(|r| r.chat_id == chat_id && r.uuid == input_id);
        if alive && queued {
            return InputReceipt::Pending;
        }
        let receipt = if consumed() == Some(true) {
            InputReceipt::Consumed
        } else {
            InputReceipt::Lost
        };
        self.input_receipts.remove(&key);
        receipt
    }
}

impl ChatManager {
    /// Use native history because the local cache includes unsent inputs.
    pub async fn provider_received_input(
        &self,
        chat_id: &str,
        input_id: &str,
        body: &str,
    ) -> Result<bool, AdapterError> {
        self.provider_received_matching(chat_id, input_id, |text| !body.is_empty() && text == body)
            .await
    }

    pub async fn provider_received_matching(
        &self,
        chat_id: &str,
        input_id: &str,
        mut matches: impl FnMut(&str) -> bool + Send,
    ) -> Result<bool, AdapterError> {
        let deps = self.shared.deps.as_ref();
        let layout = deps
            .segment_store()
            .and_then(|store| store.layout(chat_id))
            .filter(mainframe_types::segment::SegmentLayout::is_multi_segment);
        let history = match layout {
            Some(layout) => {
                crate::segments::native_reads::every_native_history(deps, chat_id, &layout).await?
            }
            None => {
                let session = self.history_session(chat_id).ok_or_else(|| {
                    AdapterError::Message(format!("no provider history for chat {chat_id}"))
                })?;
                session.load_history().await?
            }
        };
        Ok(crate::typed_history(history)
            .iter()
            .any(|message| holds_input(message, input_id, &mut matches)))
    }
}

fn holds_input(message: &ChatMessage, input_id: &str, matches: impl FnOnce(&str) -> bool) -> bool {
    if message.r#type != ChatMessageType::User {
        return false;
    }
    if let Some(uuid) = message
        .metadata
        .as_ref()
        .and_then(|metadata| metadata.get("providerInputUuid"))
        .and_then(|uuid| uuid.as_str())
        .filter(|id| !id.is_empty())
    {
        return uuid == input_id;
    }
    if message.id == input_id {
        return true;
    }
    let blocks = message.content.iter().filter_map(|block| match block {
        MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text.as_str()),
        _ => None,
    });
    matches(&blocks.collect::<String>())
}

#[cfg(test)]
#[path = "input_receipts_tests.rs"]
mod tests;
