use super::*;
use mainframe_adapter_api::AdapterError;
use mainframe_types::resume::ResumeSnapshot;
use mainframe_types::sync::LockExt as _;

#[derive(serde::Deserialize)]
#[serde(untagged)]
pub enum HistoryRetry {
    Segment(String),
    Transcript(bool),
}

tokio::task_local! {
    static HISTORY_RETRY: HistoryRetry;
}

impl HistoryRetry {
    pub async fn scope<T>(self, read: impl std::future::Future<Output = T>) -> T {
        HISTORY_RETRY.scope(self, read).await
    }
}

impl ChatManager {
    /// Resume-replay snapshot: display history plus every still-open gate for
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

    /// Display ordinals a snapshot read projected ahead of the live revisions
    /// (`MessageCache::unemitted_ordinals`); the next emission delivers them.
    pub fn unemitted_display_ordinals(&self, chat_id: &str) -> Vec<usize> {
        self.shared
            .messages
            .lock_recover()
            .unemitted_ordinals(chat_id)
    }

    pub async fn read_resume_snapshot<R>(
        &self,
        chat_id: &str,
        read: impl FnOnce(
            &[mainframe_types::display::DisplayMessage],
            Option<mainframe_types::display::StreamingLeafKind>,
            Vec<mainframe_types::adapter::ControlRequest>,
        ) -> R,
    ) -> R {
        match self.try_read_resume_snapshot(chat_id, read).await {
            Ok(snapshot) => snapshot,
            Err((_, read)) => read(&[], None, Vec::new()),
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
            Vec<mainframe_types::adapter::ControlRequest>,
        ) -> R,
    {
        let read = match self.try_read_cached_resume(chat_id, read).await {
            Ok(result) => return Ok(result),
            Err(read) => read,
        };
        let raw = mainframe_adapter_api::transcript_lookup::scope_if_needed(async {
            let explicit_retry = HISTORY_RETRY
                .try_with(|retry| matches!(retry, HistoryRetry::Transcript(true)))
                .unwrap_or(false);
            let raw = self.try_get_messages(chat_id, explicit_retry).await;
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
        let pending = self
            .permission_handler
            .pending_permissions_as_known(chat_id);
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
            Vec<mainframe_types::adapter::ControlRequest>,
        ) -> R,
    {
        self.lifecycle.await_restoring(chat_id).await;
        self.adopt_outside_turns(chat_id).await;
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
            if let Ok(Some(segment_id)) = HISTORY_RETRY.try_with(|retry| match retry {
                HistoryRetry::Segment(id) => Some(id.clone()),
                HistoryRetry::Transcript(_) => None,
            }) {
                self.retry_failed_segment(&chat, &segment_id).await;
            }
            self.reconcile_transcript(&mut chat).await;
        }
        self.event_handler.try_read_cached_resume(chat_id, read)
    }
    async fn retry_failed_segment(&self, chat: &Chat, segment_id: &str) {
        use crate::segments::compose::{SEGMENT_LOAD_ERROR_PREFIX, retry_failed_segments};

        let marker = format!("{SEGMENT_LOAD_ERROR_PREFIX}{segment_id}");
        let has_marker = || {
            self.shared
                .messages
                .lock_recover()
                .get(&chat.id)
                .into_iter()
                .flatten()
                .any(|message| message.id == marker)
        };
        if !has_marker() {
            return;
        }
        let Some(_claim) = self.lifecycle.claim_history(&chat.id).await else {
            return;
        };
        if !has_marker() {
            return;
        }
        let mut replacements =
            retry_failed_segments(self.shared.deps.as_ref(), chat, &[marker]).await;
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
                .collect::<Vec<_>>();
            cache.set(&chat.id, updated);
        }
    }
}
