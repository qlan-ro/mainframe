use super::*;
use mainframe_adapter_api::AdapterError;
use mainframe_types::resume::ResumeSnapshot;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Resume-replay snapshot: display history plus any still-open gate for
    /// `chat_id`, gathered in one call so the ACP facade's `session/resume`
    /// doesn't have to sequence `get_messages`/`get_pending_permission` itself.
    ///
    /// Keeps its `get_messages` load (so a cold chat's transcript is read
    /// exactly once), then reads `EventHandler::display_snapshot` instead of
    /// re-running `prepare`: that call brings the chat's projection current
    /// under the cache lock, the same step a live emission uses, without
    /// notifying — so a snapshot taken mid-stream matches a live
    /// `DisplayRevision` taken at the same moment, and any delta it produces
    /// carries forward to the next live emission rather than being lost.
    /// `on_message` removes the overlay before it appends the final message, so
    /// this order cannot yield both the final message and the overlay — the
    /// append's own display revision is buffered from `begin_resume` and the
    /// catch-up restores it. The overlay never enters the settled cache: this
    /// read neither writes the cache nor persists the overlay anywhere.
    pub async fn get_resume_snapshot(&self, chat_id: &str) -> ResumeSnapshot {
        self.read_resume_snapshot(chat_id, |messages, streaming, pending| ResumeSnapshot {
            messages: messages.to_vec(),
            streaming,
            pending,
        })
        .await
    }

    pub async fn read_resume_snapshot<R>(
        &self,
        chat_id: &str,
        read: impl FnOnce(
            &[mainframe_types::display::DisplayMessage],
            Option<mainframe_types::display::StreamingLeafKind>,
            Option<mainframe_types::adapter::ControlRequest>,
        ) -> R,
    ) -> R {
        match self.try_read_resume_snapshot(chat_id, read).await {
            Ok(snapshot) => snapshot,
            Err((_, read)) => read(&[], None, None),
        }
    }

    pub async fn try_read_resume_snapshot<R, F>(
        &self,
        chat_id: &str,
        read: F,
    ) -> Result<R, (AdapterError, F)>
    where
        F: FnOnce(
            &[mainframe_types::display::DisplayMessage],
            Option<mainframe_types::display::StreamingLeafKind>,
            Option<mainframe_types::adapter::ControlRequest>,
        ) -> R,
    {
        let read = match self.try_read_cached_resume(chat_id, read).await {
            Ok(result) => return Ok(result),
            Err(read) => read,
        };
        let raw = mainframe_adapter_api::transcript_lookup::scope_if_needed(async {
            let raw = self.try_get_messages(chat_id).await;
            if let Some(mut chat) = self.get_chat(chat_id) {
                self.reconcile_transcript(&mut chat).await;
            }
            raw
        })
        .await;
        let raw = match raw {
            Ok(raw) => raw,
            Err(error) => return Err((error, read)),
        };
        let pending = self.permission_handler.pending_permission_as_known(chat_id);
        Ok(self
            .event_handler
            .read_display_snapshot(chat_id, &raw, |messages, streaming| {
                read(messages, streaming, pending)
            }))
    }

    async fn try_read_cached_resume<R, F>(&self, chat_id: &str, read: F) -> Result<R, F>
    where
        F: FnOnce(
            &[mainframe_types::display::DisplayMessage],
            Option<mainframe_types::display::StreamingLeafKind>,
            Option<mainframe_types::adapter::ControlRequest>,
        ) -> R,
    {
        self.lifecycle.await_restoring(chat_id).await;
        self.lifecycle.await_offload(chat_id).await;
        let present = self
            .shared
            .messages
            .lock_recover()
            .get(chat_id)
            .is_some_and(|messages| !messages.is_empty());
        if !present {
            return Err(read);
        }
        // Reading a chat's history is a use of it.
        self.lifecycle.touch(chat_id);
        if let Some(mut chat) = self.get_chat(chat_id) {
            self.retry_failed_segments(&chat).await;
            self.reconcile_transcript(&mut chat).await;
        }
        self.event_handler.try_read_cached_resume(chat_id, read)
    }
    async fn retry_failed_segments(&self, chat: &Chat) {
        use crate::segments::compose::{SEGMENT_LOAD_ERROR_PREFIX, retry_failed_segments};

        let markers = || {
            self.shared
                .messages
                .lock_recover()
                .get(&chat.id)
                .into_iter()
                .flatten()
                .filter(|message| message.id.starts_with(SEGMENT_LOAD_ERROR_PREFIX))
                .map(|message| message.id.clone())
                .collect::<Vec<_>>()
        };
        if markers().is_empty() {
            return;
        }
        let Some(_claim) = self.lifecycle.claim_history(&chat.id).await else {
            return;
        };
        let mut replacements =
            retry_failed_segments(self.shared.deps.as_ref(), chat, &markers()).await;
        if replacements.is_empty() {
            return;
        }
        let mut cache = self.shared.messages.lock_recover();
        if let Some(messages) = cache.get(&chat.id) {
            let updated = messages
                .iter()
                .flat_map(|message| {
                    replacements
                        .remove(&message.id)
                        .unwrap_or_else(|| vec![message.clone()])
                })
                .collect();
            cache.set(&chat.id, updated);
        }
    }
}
