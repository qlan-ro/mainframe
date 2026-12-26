//! Credentials as the agent of one chat may use them. Which project and bot
//! the chat belongs to is read from the database, never taken from the agent.

use crate::credential_http::Outgoing;
use mainframe_automations::credentials::SecretValue;
use mainframe_db::credential_grants::{self, ChatIdentity};
use mainframe_db::credentials as records;
use mainframe_orchestration::ports::UsableCredential;
use mainframe_types::credential::{CredentialAccess, GrantDuration, Grantee, GranteeKind};
use mainframe_types::time::now_ms;

use super::pending::Standing;
use super::{Change, CredentialFailure, CredentialService, Lookup, Refusal};

/// So that one session cannot take every place other sessions need.
const MAX_WAITING_PER_CHAT: usize = 5;

impl CredentialService {
    async fn identity(&self, chat_id: &str) -> Result<Option<ChatIdentity>, CredentialFailure> {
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

    /// Asks a person to let this chat use `credential`, unless it already
    /// waits for that. A bot's chat asks for the bot.
    pub(crate) async fn ask_in(
        &self,
        chat_id: &str,
        credential: &str,
        access: CredentialAccess,
        send: (String, String),
    ) -> Result<Standing, CredentialFailure> {
        let chat = self.identity(chat_id).await?;
        let chat = chat.ok_or(CredentialFailure::InvalidGrant("no such chat"))?;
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
        let change = Change::Grant {
            credential_id: found.id,
            grantee: Grantee { kind, id },
            access,
            duration: GrantDuration::Once,
            chat_id: Some(chat.chat_id),
        };
        // An approval uses its request up before it stores the grant, and holds
        // this meanwhile. It also keeps two calls from asking twice.
        let _turn = self.changes.lock().await;
        if let Some(standing) = self.pending.standing(&change, &send.1, now_ms()) {
            return Ok(standing);
        }
        if self.pending.waiting_in(chat_id, now_ms()) >= MAX_WAITING_PER_CHAT {
            return Err(CredentialFailure::TooManyRequests);
        }
        self.ask_for(change, None, Some(send)).await?;
        Ok(Standing::Waiting)
    }
}
