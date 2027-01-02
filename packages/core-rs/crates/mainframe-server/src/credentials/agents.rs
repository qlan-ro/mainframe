//! Credentials as the agent of one chat may use them. Which project and bot
//! the chat belongs to is read from the database, never taken from the agent.

use crate::credential_http::Outgoing;
use mainframe_automations::credentials::SecretValue;
use mainframe_db::credential_grants::{self, ChatIdentity};
use mainframe_db::credentials as records;
use mainframe_orchestration::ports::UsableCredential;
use mainframe_types::credential::{CredentialAccess, GrantDuration, Grantee, GranteeKind};
use mainframe_types::time::now_ms;

use super::change::BOT_REMOVED;
use super::pending::{Asked, Standing};
use super::{Change, CredentialFailure, CredentialService, Lookup, Refusal};

/// So that one session cannot take every place other sessions need.
const MAX_WAITING_PER_CHAT: usize = 5;

/// What one call of an agent would send.
pub(crate) struct AgentCall {
    /// As the person sees it.
    pub(crate) preview: String,
    pub(crate) target: String,
    /// [`CredentialService::stops`] when the call began.
    pub(crate) stops: u64,
}

impl CredentialService {
    pub(super) async fn identity(
        &self,
        chat_id: &str,
    ) -> Result<Option<ChatIdentity>, CredentialFailure> {
        let id = chat_id.to_string();
        self.query(move |db| Ok(credential_grants::chat_identity(db.connection(), &id)?))
            .await
    }

    /// Every agent credential, with what this chat may already do. Never a
    /// voice or automation credential.
    pub(crate) async fn usable_in(
        &self,
        chat_id: &str,
    ) -> Result<Vec<UsableCredential>, CredentialFailure> {
        let Some(chat) = self.identity(chat_id).await? else {
            return Ok(Vec::new());
        };
        if chat.bot_removed {
            return Ok(Vec::new());
        }
        self.query(move |db| {
            let db = db.connection();
            let mut usable = Vec::new();
            for found in records::for_agents(db)? {
                let grants = credential_grants::usable_by(db, &found.id, &chat)?;
                let writes = grants
                    .iter()
                    .any(|grant| grant.access == CredentialAccess::ReadWrite);
                let approved = match (writes, grants.is_empty()) {
                    (_, true) => None,
                    (true, _) if found.access == CredentialAccess::ReadWrite => {
                        Some(CredentialAccess::ReadWrite)
                    }
                    _ => Some(CredentialAccess::Read),
                };
                usable.push(UsableCredential {
                    name: found.name,
                    hosts: found.hosts,
                    access: found.access,
                    approved,
                });
            }
            Ok(usable)
        })
        .await
    }

    /// [`Self::resolve`] for whoever the chat belongs to.
    pub(crate) async fn resolve_in(
        &self,
        chat_id: &str,
        credential: &str,
        request: &Outgoing,
    ) -> Result<SecretValue, Refusal> {
        let chat = self.identity(chat_id).await?.ok_or(Refusal::NoGrant)?;
        self.resolve(Lookup {
            credential: credential.to_string(),
            chat_id: chat.chat_id,
            bot_id: chat.bot_id,
            project_id: chat.project_id,
            url: request.url.clone(),
            method: request.method.clone(),
            target: Some(request.target.clone()),
        })
        .await
    }

    /// What an agent of this chat asks for. A bot's chat asks for the bot.
    async fn use_in(
        &self,
        chat: ChatIdentity,
        credential: &str,
        access: CredentialAccess,
    ) -> Result<Change, CredentialFailure> {
        let key = credential.to_string();
        let found = self
            .query(move |db| {
                records::find_for_agent(db.connection(), &key)?.ok_or(CredentialFailure::NotFound)
            })
            .await?;
        let (kind, id) = match chat.bot_id {
            Some(bot) => (GranteeKind::Bot, bot),
            None => (GranteeKind::Project, chat.project_id),
        };
        Ok(Change::Grant {
            credential_id: found.id,
            grantee: Grantee { kind, id },
            access,
            duration: GrantDuration::Once,
            chat_id: Some(chat.chat_id),
        })
    }

    /// Whether this same call was declined after it went back to its agent,
    /// which hears it once, also when a wider approval came since.
    pub(crate) async fn declined(
        &self,
        chat_id: &str,
        credential: &str,
        access: CredentialAccess,
        target: &str,
    ) -> Result<bool, CredentialFailure> {
        let Some(chat) = self.identity(chat_id).await? else {
            return Ok(false);
        };
        match self.use_in(chat, credential, access).await {
            Ok(change) => Ok(self.pending.declined(&change, target, now_ms())),
            Err(CredentialFailure::NotFound) => Ok(false),
            Err(failure) => Err(failure),
        }
    }

    /// How often the chat's agent was stopped or crashed so far.
    pub(crate) fn stops(&self, chat_id: &str) -> u64 {
        self.pending.stops(chat_id)
    }

    /// Asks a person to let this chat use `credential`, unless it already
    /// waits for that. `waits_for` is the request this call waited for before.
    pub(crate) async fn ask_in(
        &self,
        chat_id: &str,
        credential: &str,
        access: CredentialAccess,
        call: AgentCall,
        waits_for: Option<&str>,
    ) -> Result<Asked, CredentialFailure> {
        let chat = self.identity(chat_id).await?;
        let chat = chat.ok_or(CredentialFailure::InvalidGrant("no such chat"))?;
        if chat.bot_removed {
            return Err(CredentialFailure::InvalidGrant(BOT_REMOVED));
        }
        let change = self.use_in(chat, credential, access).await?;
        // An approval uses its request up before it stores the grant, and holds
        // this meanwhile. It also keeps two calls from asking twice.
        let _turn = self.changes.lock().await;
        let standing = self
            .pending
            .standing(&change, &call.target, waits_for, now_ms());
        if let Some(asked) = standing {
            return Ok(asked);
        }
        if self.pending.waiting_in(chat_id, now_ms()) >= MAX_WAITING_PER_CHAT {
            return Err(CredentialFailure::TooManyRequests);
        }
        let request = self.ask_for(change, None, Some(call)).await?;
        Ok(Asked {
            request: request.id,
            standing: Standing::Waiting,
        })
    }

    /// A call that waited for the request went back to its agent.
    pub(crate) fn stopped_waiting(&self, request: &str) {
        self.pending.leave(request, now_ms());
    }
}
