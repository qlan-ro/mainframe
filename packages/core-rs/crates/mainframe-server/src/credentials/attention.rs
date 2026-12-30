//! Chats whose agent waits for a decision, and who is told when that changes.

use std::collections::HashSet;
use std::sync::Arc;

use mainframe_chat::credential_waits::CredentialWaits;
use mainframe_types::credential::CredentialGrant;
use mainframe_types::time::now_ms;

use super::pending::PendingRequest;
use super::{CredentialService, ValueSource};

pub(crate) trait ChatAttention: Send + Sync {
    /// A new request waits in the chat.
    fn asked(&self, chat_id: &str);
    /// The chat's agent needs a key in its `.env.local`.
    fn needs_key(&self, chat_id: &str, name: &str);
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

    /// Ends the requests a stored grant already answers.
    pub(super) fn settle_covered(&self, grant: Option<&CredentialGrant>) {
        let Some(grant) = grant else { return };
        for chat in self.pending.approve_covered(grant, now_ms()) {
            self.settled(Some(&chat));
        }
    }

    /// Ends the requests about a credential that is gone.
    pub(super) fn settle_removed(&self, credential_id: &str) {
        for chat in self.pending.withdraw_credential(credential_id, now_ms()) {
            self.settled(Some(&chat));
        }
    }
}

impl CredentialWaits for CredentialService {
    fn waiting_chats(&self) -> HashSet<String> {
        let mut chats = self.chats_to_approve();
        chats.extend(self.env_keys.chats());
        chats
    }

    fn chats_to_approve(&self) -> HashSet<String> {
        let waiting = self.pending.list(now_ms());
        let chats = waiting.iter().filter_map(PendingRequest::chat_id);
        chats.map(str::to_string).collect()
    }

    fn env_keys_of(&self, chat_id: &str) -> Vec<String> {
        let waiting = self.env_keys.of_chat(chat_id);
        waiting.into_iter().map(|one| one.id).collect()
    }

    fn withdraw_env_keys(&self, chat_id: &str, ids: &[String]) {
        if self.env_keys.withdraw(ids) {
            self.settled(Some(chat_id));
        }
    }

    fn withdraw_chat(&self, chat_id: &str) {
        let waited = self.env_keys.withdraw(&self.env_keys_of(chat_id));
        if self.pending.withdraw_chat(chat_id, now_ms()) || waited {
            self.settled(Some(chat_id));
        }
    }
}
