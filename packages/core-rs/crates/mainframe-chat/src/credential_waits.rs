//! Chats whose agent waits until the user approves a stored credential or fills
//! in a key for a program. The requests live in the daemon's credential service, which `mainframe-server`
//! attaches once at boot. A manager without one sees no such chat.

use std::collections::HashSet;

pub trait CredentialWaits: Send + Sync {
    fn waiting_chats(&self) -> HashSet<String>;
    /// Those of [`Self::waiting_chats`] that wait for an approval.
    fn chats_to_approve(&self) -> HashSet<String>;
    /// The ids of the keys the chat waits for, those its agent is being told about included.
    fn env_keys_of(&self, chat_id: &str) -> Vec<String>;
    /// The person wrote to the agent instead of filling these in.
    fn withdraw_env_keys(&self, chat_id: &str, ids: &[String]);
    /// The chat's agent crashed, so no call waits for an approval any more. A key for a program stays
    /// asked for: nothing runs while the chat waits for one.
    fn withdraw_approvals(&self, chat_id: &str);
    /// The chat's agent was stopped, so nobody waits for its requests any more.
    fn withdraw_chat(&self, chat_id: &str);
}
