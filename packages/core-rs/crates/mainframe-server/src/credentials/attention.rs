//! Chats whose agent waits for a decision, and who is told when that changes.

use std::collections::HashSet;
use std::sync::Arc;

use mainframe_chat::credential_waits::CredentialWaits;
use mainframe_db::credential_grants::{chat_identity, grantee_details};
use mainframe_db::{DatabaseManager, DbError};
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

    /// Runs `removal` while nothing is asked for, approved or filled in, then
    /// ends what removed bots and their chats ask for. Their grants stay and
    /// reach nobody.
    pub(crate) async fn while_removing<T>(&self, removal: impl Future<Output = T>) -> T {
        let _turn = self.changes.lock().await;
        let removed = removal.await;
        self.end_removed().await;
        removed
    }

    async fn end_removed(&self) {
        let requests = self.pending.list(now_ms());
        let keys = self.env_keys.chats();
        let gone = self.query(move |db| Ok(without_bot(db, &requests, keys)?));
        let (requests, chats) = match gone.await {
            Ok(gone) => gone,
            // No approval or call gets further: each looks the bot up itself.
            Err(err) => {
                tracing::error!(error = %err, "requests of a removed bot could not be ended");
                return;
            }
        };
        let mut ended = self.pending.withdraw_ids(&requests, now_ms());
        for chat in chats {
            if self.env_keys.withdraw(&self.env_keys.ids_of(&chat)) {
                ended.insert(chat);
            }
        }
        for chat in ended {
            self.settled(Some(&chat));
        }
    }
}

/// The ids of `requests`, and those of `chats`, that belong to a removed bot.
fn without_bot(
    db: &DatabaseManager,
    requests: &[PendingRequest],
    mut chats: HashSet<String>,
) -> Result<(HashSet<String>, HashSet<String>), DbError> {
    let db = db.connection();
    let removed = |chat: &str| -> Result<bool, DbError> {
        Ok(chat_identity(db, chat)?.is_some_and(|chat| chat.bot_removed))
    };
    let mut ids = HashSet::new();
    for request in requests {
        let Some(grant) = &request.fields.grant else {
            continue;
        };
        let of_chat = grant.chat_id.as_deref().map(removed).transpose()?;
        if of_chat == Some(true) || grantee_details(db, &grant.grantee)?.is_none() {
            ids.insert(request.id.clone());
        }
    }
    let mut gone = HashSet::new();
    for chat in chats.drain() {
        if removed(&chat)? {
            gone.insert(chat);
        }
    }
    Ok((ids, gone))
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
        self.env_keys.ids_of(chat_id)
    }

    fn withdraw_env_keys(&self, chat_id: &str, ids: &[String]) {
        if self.env_keys.withdraw(ids) {
            self.settled(Some(chat_id));
        }
    }

    fn withdraw_approvals(&self, chat_id: &str) {
        if self.pending.withdraw_chat(chat_id, now_ms()) {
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
