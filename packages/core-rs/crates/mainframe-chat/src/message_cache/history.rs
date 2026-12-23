use super::*;

impl MessageCache {
    pub fn set(&mut self, chat_id: &str, messages: impl Into<SharedHistory>) {
        let messages = self.merge_history(chat_id, messages.into());
        self.replace_messages(chat_id, messages);
    }

    pub(crate) fn set_and_snapshot(
        &mut self,
        chat_id: &str,
        messages: impl Into<SharedHistory>,
    ) -> SharedHistory {
        let messages = self.merge_history(chat_id, messages.into());
        self.replace_messages(chat_id, Arc::clone(&messages));
        messages
    }

    fn merge_history(&mut self, chat_id: &str, mut messages: SharedHistory) -> SharedHistory {
        let timings = self.tool_timings.entry(chat_id.to_owned()).or_default();
        timings.observe_history(&messages);
        if timings.differs(&messages) {
            timings.apply(Arc::<Vec<_>>::make_mut(&mut messages));
        }
        messages
    }

    fn replace_messages(&mut self, chat_id: &str, messages: SharedHistory) {
        self.track_key(chat_id);
        self.cache.insert(chat_id.to_owned(), messages);
        self.drop_projection(chat_id);
        self.weigh(chat_id);
        self.evict_if_needed(chat_id);
    }
}
