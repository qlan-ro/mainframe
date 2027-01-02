//! Keys a program reads from its environment. An agent asks for one by name,
//! the person types it, and it goes into the session's `.env.local`. Here are
//! only the names that wait. They live in memory: after a restart the agent
//! asks again.

use std::collections::HashSet;
use std::sync::Mutex;

use mainframe_chat::chat_cwd::chat_cwd;
use mainframe_services::workspace::env_file::{EnvFileError, prepare};
use mainframe_types::sync::LockExt as _;
use serde::Serialize;

use super::change::BOT_REMOVED;
use super::{CredentialFailure, CredentialService};

const MAX_PER_CHAT: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvKeyRequest {
    pub id: String,
    pub chat_id: String,
    pub name: String,
    /// The folder belongs to a repository, which will ignore the file.
    pub git: bool,
    /// The person answered and the agent has not heard of it yet: it waits, but not for them.
    #[serde(skip)]
    answered: bool,
}

#[derive(Default)]
pub(super) struct EnvKeys(Mutex<Vec<EnvKeyRequest>>);

impl EnvKeys {
    pub(super) fn chats(&self) -> HashSet<String> {
        let waiting = self.0.lock_recover();
        waiting.iter().map(|one| one.chat_id.clone()).collect()
    }

    /// Whether any of `ids` waited.
    pub(super) fn withdraw(&self, ids: &[String]) -> bool {
        let mut waiting = self.0.lock_recover();
        let before = waiting.len();
        waiting.retain(|one| !ids.contains(&one.id));
        waiting.len() != before
    }

    pub(super) fn ids_of(&self, chat_id: &str) -> Vec<String> {
        let waiting = self.0.lock_recover();
        let of_chat = waiting.iter().filter(|one| one.chat_id == chat_id);
        of_chat.map(|one| one.id.clone()).collect()
    }

    fn open_in(&self, chat_id: &str) -> Vec<EnvKeyRequest> {
        let waiting = self.0.lock_recover();
        let open = waiting
            .iter()
            .filter(|one| one.chat_id == chat_id && !one.answered);
        open.cloned().collect()
    }

    fn set_answered(&self, id: &str, answered: bool) -> Option<EnvKeyRequest> {
        let mut waiting = self.0.lock_recover();
        let mut found = waiting.iter_mut();
        let one = found.find(|one| one.id == id && one.answered != answered)?;
        one.answered = answered;
        Some(one.clone())
    }
}

#[derive(Debug, thiserror::Error)]
pub enum EnvKeyFailure {
    #[error("The agent no longer waits for this key.")]
    NotFound,
    #[error(transparent)]
    File(#[from] EnvFileError),
    #[error(transparent)]
    Store(#[from] CredentialFailure),
}

impl CredentialService {
    /// The folder the chat's session works in, read from what is stored.
    async fn folder_of(&self, chat_id: &str) -> Result<Option<String>, CredentialFailure> {
        let id = chat_id.to_string();
        self.query(move |db| {
            let Some(chat) = db.chats.get(&id)? else {
                return Ok(None);
            };
            let project = db.projects.get(&chat.project_id)?;
            Ok(chat_cwd(&chat, project.map(|project| project.path)))
        })
        .await
    }

    async fn folder_to_fill(&self, chat_id: &str) -> Result<Option<String>, CredentialFailure> {
        match self.identity(chat_id).await? {
            Some(chat) if !chat.bot_removed => self.folder_of(chat_id).await,
            _ => Ok(None),
        }
    }

    /// Asks once per name while it waits.
    pub(crate) async fn ask_env_key(
        &self,
        chat_id: &str,
        name: &str,
    ) -> Result<(), CredentialFailure> {
        let _turn = self.changes.lock().await;
        let chat = self.identity(chat_id).await?;
        if chat.is_some_and(|chat| chat.bot_removed) {
            return Err(CredentialFailure::InvalidGrant(BOT_REMOVED));
        }
        let folder = self.folder_of(chat_id).await?;
        let folder = folder.ok_or(CredentialFailure::InvalidGrant("no such chat"))?;
        let git = mainframe_services::workspace::in_repository(&folder);
        {
            let mut waiting = self.env_keys.0.lock_recover();
            let of_chat = waiting
                .iter()
                .filter(|one| one.chat_id == chat_id && !one.answered);
            if of_chat.clone().any(|one| one.name == name) {
                return Ok(());
            }
            if of_chat.count() >= MAX_PER_CHAT {
                return Err(CredentialFailure::TooManyRequests);
            }
            waiting.push(EnvKeyRequest {
                id: nanoid::nanoid!(),
                chat_id: chat_id.to_string(),
                name: name.to_string(),
                git,
                answered: false,
            });
        }
        if let Some(attention) = self.attention.get() {
            attention.needs_key(chat_id, name);
        }
        Ok(())
    }

    pub(crate) fn env_keys(&self, chat_id: &str) -> Vec<EnvKeyRequest> {
        self.env_keys.open_in(chat_id)
    }

    /// Writes the key, or goes on without it for `None`. A key that could not
    /// be written is asked for still. The chat waits until [`Self::env_key_told`].
    /// A removed bot gets none.
    pub(crate) async fn answer_env_key(
        &self,
        id: &str,
        value: Option<&str>,
    ) -> Result<EnvKeyRequest, EnvKeyFailure> {
        let request = self
            .env_keys
            .set_answered(id, true)
            .ok_or(EnvKeyFailure::NotFound)?;
        if let Some(value) = value
            && let Err(error) = self.fill(&request, value).await
        {
            self.env_keys.set_answered(id, false);
            return Err(error);
        }
        Ok(request)
    }

    async fn fill(&self, request: &EnvKeyRequest, value: &str) -> Result<(), EnvKeyFailure> {
        let folder = self.folder_to_fill(&request.chat_id).await?;
        let folder = folder.ok_or(EnvKeyFailure::NotFound)?;
        let ready = prepare(&folder, &request.name, value).await?;
        // Git can take long, so others wait for the write only.
        let _turn = self.changes.lock().await;
        match self.folder_to_fill(&request.chat_id).await? {
            Some(now) if now == folder => Ok(ready.write().await?),
            Some(_) => Err(EnvFileError::Unwritable.into()),
            None => Err(EnvKeyFailure::NotFound),
        }
    }

    /// The agent heard of the answer, or can't.
    pub(crate) fn env_key_told(&self, request: &EnvKeyRequest) {
        if self.env_keys.withdraw(std::slice::from_ref(&request.id)) {
            self.settled(Some(&request.chat_id));
        }
    }
}
