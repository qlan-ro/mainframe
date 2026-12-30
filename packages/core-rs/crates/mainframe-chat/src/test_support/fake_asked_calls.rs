use mainframe_types::seam_error::SeamError;
use mainframe_types::sync::LockExt as _;

use super::FakeDeps;
use crate::chat_manager::AskedCalls;

impl AskedCalls for FakeDeps {
    fn asked_calls(&self, chat_id: &str) -> Result<Vec<String>, SeamError> {
        crate::test_support::storage_call("asked_calls");
        let asked = self.store.asked_calls.lock_recover();
        Ok(asked.get(chat_id).cloned().unwrap_or_default())
    }
    fn set_asked_calls(&self, chat_id: &str, calls: &[String]) -> Result<(), SeamError> {
        crate::test_support::storage_call("set_asked_calls");
        let hook = self.store.asked_write_hook.lock_recover().take();
        if let Some(hook) = hook {
            hook();
        }
        let mut asked = self.store.asked_calls.lock_recover();
        asked.insert(chat_id.to_owned(), calls.to_vec());
        Ok(())
    }
}
