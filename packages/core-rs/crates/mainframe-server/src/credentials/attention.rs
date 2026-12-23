//! Chats whose agent waits for a decision, and who is told when that changes.

use std::collections::HashSet;
use std::sync::Arc;

use mainframe_chat::credential_waits::CredentialWaits;
use mainframe_types::time::now_ms;

use super::pending::PendingRequest;
use super::{CredentialService, ValueSource};

pub(crate) trait ChatAttention: Send + Sync {
    /// A new request waits in the chat.
    fn asked(&self, chat_id: &str);
    /// A request of the chat was decided or expired.
    fn settled(&self, chat_id: &str);
}

impl CredentialService {
    /// First attachment wins.
    pub(crate) fn attach_attention(&self, attention: Arc<dyn ChatAttention>) {
        /* expected */
        let _ = self.attention.set(attention);
    }

    /// Follows a new request until it expires: its value has to go, and its
    /// chat stops waiting.
    pub(super) fn follow(&self, request: &PendingRequest) {
        let chat = request.chat_id().map(str::to_string);
        if chat.is_none() && request.fields.value != ValueSource::Held {
            return;
        }
        let told = self.attention.get().cloned().zip(chat);
        if let Some((attention, chat)) = &told {
            attention.asked(chat);
        }
        self.pending.on_expiry(request, now_ms, move || {
            if let Some((attention, chat)) = told {
                attention.settled(&chat);
            }
        });
    }

    pub(super) fn settled(&self, chat: Option<&str>) {
        if let Some((attention, chat)) = self.attention.get().zip(chat) {
            attention.settled(chat);
        }
    }
}

impl CredentialWaits for CredentialService {
    fn waiting_chats(&self) -> HashSet<String> {
        let waiting = self.pending.list(now_ms());
        let chats = waiting.iter().filter_map(PendingRequest::chat_id);
        chats.map(str::to_string).collect()
    }
}
