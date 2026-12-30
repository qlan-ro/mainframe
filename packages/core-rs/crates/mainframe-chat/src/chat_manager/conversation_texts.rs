//! What a chat says, for finding the files it links to. Kept in memory: the session above many
//! worktrees is asked again for each of them.
use super::*;
use crate::HistoryValidation;
use mainframe_adapter_api::AdapterError;
use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;
use mainframe_types::sync::LockExt as _;
use std::collections::VecDeque;

const MAX_BYTES: usize = 16 * 1024 * 1024;

type Texts = Arc<[String]>;

struct Known {
    chat_id: String,
    /// The transcript as it was read.
    read: HistoryValidation,
    texts: Texts,
}

#[derive(Default)]
pub(super) struct ConversationTexts {
    /// The one used last is at the end.
    known: Mutex<VecDeque<Known>>,
    /// One lock per chat, so whoever asks at the same time shares a reading.
    reading: mainframe_runtime::sync::KeyedMutex,
}

impl ConversationTexts {
    fn get(&self, chat_id: &str) -> Option<(HistoryValidation, Texts)> {
        let known = self.known.lock_recover();
        let found = known.iter().find(|known| known.chat_id == chat_id)?;
        Some((found.read.clone(), found.texts.clone()))
    }

    fn put(&self, chat_id: &str, read: Option<HistoryValidation>, texts: &Texts) {
        let mut known = self.known.lock_recover();
        known.retain(|known| known.chat_id != chat_id);
        let Some(read) = read else { return };
        known.push_back(Known {
            chat_id: chat_id.to_owned(),
            read,
            texts: texts.clone(),
        });
        let size = |known: &Known| known.texts.iter().map(String::len).sum::<usize>();
        let mut bytes: usize = known.iter().map(size).sum();
        while bytes > MAX_BYTES
            && let Some(oldest) = known.pop_front()
        {
            bytes -= size(&oldest);
        }
    }
}

impl ChatManager {
    pub(super) async fn conversation_texts(&self, chat_id: &str) -> Result<Texts, AdapterError> {
        mainframe_adapter_api::transcript_lookup::scope_if_needed(async {
            let _reading = self.texts.reading.acquire(chat_id).await;
            // Its transcript lags behind what it says.
            if !self.is_chat_working(chat_id)
                && let Some((read, texts)) = self.texts.get(chat_id)
                && self.transcript_unchanged(chat_id, &read).await
            {
                self.texts.put(chat_id, Some(read), &texts);
                return Ok(texts);
            }
            let (messages, read) = self.search_history(chat_id).await?;
            let contents = messages.iter().flat_map(|message| &message.content);
            let texts: Texts = contents
                .filter_map(|content| match content {
                    MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text.clone()),
                    _ => None,
                })
                .collect();
            self.texts.put(chat_id, read, &texts);
            Ok(texts)
        })
        .await
    }
}
