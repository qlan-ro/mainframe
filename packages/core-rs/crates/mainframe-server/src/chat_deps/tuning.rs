use super::*;

/// Everything on a chat row its resolved tuning depends on.
pub(super) fn tuning_inputs(chat: &Chat) -> impl PartialEq + '_ {
    let Chat {
        adapter_id,
        model,
        tuning,
        project_id,
        ..
    } = chat;
    let place = (project_id, chat.directory_override());
    (adapter_id, model, tuning, place)
}

impl DaemonChatDeps {
    pub(super) fn emit_storage_error(&self, chat_id: &str, error: SeamError) {
        tracing::error!(%error, chat_id, "chat storage operation failed");
        self.emit_event(DaemonEvent::Error {
            chat_id: Some(chat_id.into()),
            error: error.to_string(),
        });
    }

    pub(super) fn stored_chat(&self, chat_id: &str) -> Option<Chat> {
        self.chats_get(chat_id).unwrap_or_else(|error| {
            self.emit_storage_error(chat_id, error);
            None
        })
    }

    pub(super) async fn tuning_of(&self, chat: &Chat, model: Option<&str>) -> ResolvedTuning {
        let models = match self.adapters.get(&chat.adapter_id) {
            Some(adapter) => match adapter.catalog() {
                catalog if catalog.is_empty() => adapter
                    .refresh_catalog(None)
                    .await
                    .inspect_err(|error| tracing::warn!(%error, "tuning catalog refresh failed"))
                    .unwrap_or_default()
                    .unwrap_or_default(),
                catalog => catalog,
            },
            None => Vec::new(),
        };
        let place = crate::cli_defaults::Place::of(chat);
        let cli = crate::cli_defaults::read(&self.db, &self.adapters, &chat.adapter_id, place);
        resolve_tuning_for_chat(chat, model, &self.db, &models, cli).await
    }
}
