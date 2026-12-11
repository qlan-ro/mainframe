use super::*;

impl DaemonChatDeps {
    pub(super) fn session_codex_home(
        &self,
        chat_id: &str,
    ) -> Result<Option<std::path::PathBuf>, SeamError> {
        let id = chat_id.to_owned();
        self.db
            .call_blocking(move |db| db.chats.vendor_store(&id))
            .map_err(SeamError::new)
            .and_then(|store| crate::codex_home::path_for_store(&self.data_dir, store))
            .inspect_err(|error| self.emit_storage_error(chat_id, error.clone()))
    }

    pub(super) fn lookup_codex_home(
        &self,
        adapter_id: &str,
        chat_id: &str,
    ) -> Result<Option<std::path::PathBuf>, SeamError> {
        if adapter_id != "codex" {
            return Ok(None);
        }
        self.session_codex_home(chat_id)
    }
}
