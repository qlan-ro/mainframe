use super::*;
use mainframe_db::VendorStore;

impl DaemonChatDeps {
    pub(super) fn session_codex_home(
        &self,
        chat_id: &str,
    ) -> Result<Option<std::path::PathBuf>, SeamError> {
        let id = chat_id.to_owned();
        let store = self
            .db
            .call_blocking(move |db| db.chats.vendor_store(&id))
            .map_err(SeamError::new);
        let owner = self.codex_owner_home.as_deref();
        store
            .and_then(|store| match store {
                VendorStore::Mainframe => {
                    crate::codex_home::linked_home(&self.data_dir, owner).map(Some)
                }
                VendorStore::Owner | VendorStore::Pending => Ok(None),
            })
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
