//! Provider receipts for steered inputs that must settle exactly once (a
//! delegated task's result). Claude takes a steer as a line on stdin and
//! replays its uuid when it reads it; until then the input can still be lost
//! with the subprocess. Each such input is registered here before the write
//! and marked when the provider's replay names it.

use mainframe_adapter_api::AdapterError;
use mainframe_db::idle_compaction_queue::QueuedInput;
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
    /// Whether the provider's own transcript of `chat_id` holds the input
    /// `input_id`, or a user message carrying one of `markers`: the receipt
    /// for a steer whose answer was lost (with the subprocess, or with the
    /// previous daemon). Read from the provider's files alone, never from
    /// Mainframe's own copy, which stores a message before the provider
    /// reads it. Every native session of a composed chat must load: one
    /// that fails is an error, never an absent input.
    pub async fn provider_received_input(
        &self,
        chat_id: &str,
        input_id: &str,
        markers: &[String],
    ) -> Result<bool, AdapterError> {
        self.history_holds(chat_id, input_id, Receipt::Steer(markers))
            .await
    }

    pub(super) async fn provider_received_result(
        &self,
        chat_id: &str,
        input: &QueuedInput,
    ) -> Result<bool, AdapterError> {
        self.history_holds(chat_id, &input.uuid, Receipt::Batch(&input.prepared_text))
            .await
    }

    async fn history_holds(
        &self,
        chat_id: &str,
        input_id: &str,
        receipt: Receipt<'_>,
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
        Ok(history
            .iter()
            .any(|message| holds_input(message, input_id, &receipt)))
    }
}

enum Receipt<'a> {
    Steer(&'a [String]),
    Batch(&'a str),
}

fn holds_input(message: &ChatMessage, input_id: &str, receipt: &Receipt<'_>) -> bool {
    if message.r#type != ChatMessageType::User {
        return false;
    }
    let named = message.id == input_id
        || message
            .metadata
            .as_ref()
            .and_then(|metadata| metadata.get("providerInputUuid"))
            .and_then(|uuid| uuid.as_str())
            == Some(input_id);
    if named {
        return true;
    }
    let mut blocks = message.content.iter().filter_map(|block| match block {
        MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text.as_str()),
        _ => None,
    });
    match receipt {
        Receipt::Steer(markers) => blocks.next().is_some_and(|text| {
            markers
                .iter()
                .any(|marker| text.starts_with(marker.as_str()))
        }),
        Receipt::Batch(body) => !body.is_empty() && blocks.flat_map(str::bytes).eq(body.bytes()),
    }
}

#[cfg(test)]
#[path = "input_receipts_tests.rs"]
mod tests;
