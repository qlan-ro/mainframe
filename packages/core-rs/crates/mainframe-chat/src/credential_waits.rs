//! Chats whose agent waits until the user approves a stored credential. The
//! requests live in the daemon's credential service, which `mainframe-server`
//! attaches once at boot. A manager without one sees no such chat.

use std::collections::HashSet;

pub trait CredentialWaits: Send + Sync {
    fn waiting_chats(&self) -> HashSet<String>;
}
