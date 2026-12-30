use super::search_files::Entry;
use super::*;
use crate::{HistoryValidation, message_cache::SharedHistory};
use mainframe_adapter_api::AdapterError;
use mainframe_types::sync::LockExt as _;
use serde::{Serialize, de::DeserializeOwned};

impl ChatManager {
    pub async fn index_conversation<T: Send + Serialize + DeserializeOwned + 'static>(
        &self,
        chat_id: &str,
        build: impl FnOnce(&[DisplayMessage]) -> T + Send + 'static,
    ) -> Result<T, AdapterError> {
        mainframe_adapter_api::transcript_lookup::scope_if_needed(async {
            let cache = self.search_cacheable(chat_id);
            if cache && let Some(index) = self.read_index(chat_id).await {
                return Ok(index);
            }
            let (raw, validation) = self.search_history(chat_id).await?;
            let shared = self.shared.clone();
            let id = chat_id.to_owned();
            tokio::task::spawn_blocking(move || {
                let deps = &shared.deps;
                let categories = deps.get_tool_categories(&id);
                let rows = deps.prepare_messages_for_client(&id, &raw, categories.as_ref());
                let index = build(&rows);
                if cache && let Some(validation) = validation {
                    let known = |id: &str| !matches!(deps.chats_get(id), Ok(None));
                    let entry = Entry::new(validation, &index);
                    if let Err(error) = shared.search_files.write(&id, entry, known) {
                        tracing::warn!(chat_id=id,%error,"could not save search index");
                    }
                    if !matches!(deps.chats_get(&id), Ok(Some(_))) {
                        shared.search_files.delete(&id);
                    }
                }
                index
            })
            .await
            .map_err(|_| AdapterError::Message("Could not index this session".into()))
        })
        .await
    }

    fn search_cacheable(&self, id: &str) -> bool {
        self.idle_history_eligible(id)
            && self
                .shared
                .deps
                .idle_queue_list(id)
                .is_ok_and(|rows| rows.is_empty())
    }

    async fn read_index<T: DeserializeOwned + Send + 'static>(&self, id: &str) -> Option<T> {
        let shared = self.shared.clone();
        let key = id.to_owned();
        let entry: Entry<T> = tokio::task::spawn_blocking(move || shared.search_files.read(&key))
            .await
            .ok()??;
        if !self.transcript_unchanged(id, &entry.validation).await {
            self.shared.search_files.delete(id);
            return None;
        }
        self.search_cacheable(id).then_some(entry.index)
    }

    pub(super) async fn transcript_unchanged(&self, id: &str, read: &HistoryValidation) -> bool {
        if let Some(layout) = self.multi_segment_layout(id) {
            return self.shared.validate_composed(id, &layout, read).await;
        }
        let Some(session) = self.history_session(id) else {
            return false;
        };
        let context = self.shared.history_context(id);
        HistorySnapshotCache::validate(session.as_ref(), context.as_deref(), read).await
    }

    pub(super) async fn search_history(
        &self,
        id: &str,
    ) -> Result<(SharedHistory, Option<HistoryValidation>), AdapterError> {
        if self.is_chat_working(id)
            && let Some(raw) = self
                .shared
                .messages
                .lock_recover()
                .shared(id)
                .filter(|m| !m.is_empty())
        {
            return Ok((raw, None));
        }
        if let Some(composed) = self.shared.compose_pinned(id, true).await {
            let (history, pin) = composed?;
            let mut messages = Arc::new(history.messages);
            self.shared.preview_held_queue(id, &mut messages)?;
            return Ok((messages, pin));
        }
        let Some(session) = self.history_session(id) else {
            return Ok(Default::default());
        };
        let context = self.shared.history_context(id);
        let before = HistorySnapshotCache::fingerprint(session.as_ref(), context.as_deref()).await;
        let raw = session.load_history_background().await?;
        let pin = match (before, session.history_dependencies()) {
            (Some(stamps), Some(deps)) => {
                let pin = HistoryValidation::new(stamps, deps, session.history_state());
                HistorySnapshotCache::validate(session.as_ref(), context.as_deref(), &pin)
                    .await
                    .then_some(pin)
            }
            _ => None,
        };
        let messages = self
            .shared
            .preview_idle_history(id, Arc::new(remap_history(raw, id)))?;
        Ok((messages, pin))
    }
}
