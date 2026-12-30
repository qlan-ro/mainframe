use super::*;
use mainframe_chat::chat_manager::AskedCalls;

impl AskedCalls for DaemonChatDeps {
    fn asked_calls(&self, chat_id: &str) -> Result<Vec<String>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| d.chats.asked_calls(id))
    }

    fn set_asked_calls(&self, chat_id: &str, calls: &[String]) -> Result<(), SeamError> {
        let calls = calls.to_vec();
        super::store_queue::on_chat(&self.db, chat_id, move |d, id| {
            d.chats.set_asked_calls(id, &calls)
        })
    }
}
