use super::*;
use mainframe_db::idle_compaction_queue::QueuedInput;
use mainframe_types::sync::LockExt as _;

impl ChatShared {
    pub(crate) fn persist_exit_steer(&self, chat_id: &str, input: &QueuedInput) -> bool {
        let mut volatile = self.volatile_steers.lock_recover();
        match self.deps.idle_queue_put(chat_id, input) {
            Ok(()) => true,
            Err(error) => {
                tracing::warn!(chat_id, %error, "uncertain steer recovery is only in memory");
                volatile
                    .entry(chat_id.to_owned())
                    .or_default()
                    .push(input.clone());
                false
            }
        }
    }

    pub(super) fn persist_queue_input(
        &self,
        chat_id: &str,
        input: &QueuedInput,
    ) -> Result<(), SendError> {
        let mut volatile = self.volatile_steers.lock_recover();
        if let Some(inputs) = volatile.get_mut(chat_id) {
            inputs.retain(|pending| {
                if let Err(error) = self.deps.idle_queue_put(chat_id, pending) {
                    tracing::warn!(chat_id, %error, "could not persist uncertain steer recovery");
                    return true;
                }
                false
            });
            if inputs.is_empty() {
                volatile.remove(chat_id);
            }
        }
        self.deps.idle_queue_put(chat_id, input)?;
        Ok(())
    }

    pub(super) fn dismiss_volatile_steer(&self, chat_id: &str, message_id: &str) -> Option<String> {
        let mut volatile = self.volatile_steers.lock_recover();
        let inputs = volatile.get_mut(chat_id)?;
        let index = inputs
            .iter()
            .position(|input| input.message.id == message_id)?;
        let input = inputs.remove(index);
        if inputs.is_empty() {
            volatile.remove(chat_id);
        }
        Some(input.uuid)
    }
}
