//! The Live sessions that may still cost money.

use std::sync::Mutex;

use mainframe_types::sync::LockExt as _;

use super::key::VoiceKey;

struct Session {
    id: String,
    /// The key it was started with, so replacing the key cannot strand it.
    key: VoiceKey,
    /// An end was not confirmed, and a background task keeps trying.
    retrying: bool,
}

/// In the order they started. One leaves only when its end is confirmed.
#[derive(Default)]
pub(super) struct Sessions(Mutex<Vec<Session>>);

impl Sessions {
    pub(super) fn add(&self, id: String, key: VoiceKey) {
        self.0.lock_recover().push(Session {
            id,
            key,
            retrying: false,
        });
    }

    pub(super) fn remove(&self, id: &str) {
        self.0.lock_recover().retain(|session| session.id != id);
    }

    pub(super) fn key_of(&self, id: &str) -> Option<VoiceKey> {
        let sessions = self.0.lock_recover();
        let session = sessions.iter().find(|session| session.id == id)?;
        Some(session.key.clone())
    }

    pub(super) fn latest(&self) -> Option<String> {
        self.0.lock_recover().last().map(|s| s.id.clone())
    }

    /// Those nothing is ending yet.
    pub(super) fn running(&self) -> Vec<String> {
        let sessions = self.0.lock_recover();
        let running = sessions.iter().filter(|session| !session.retrying);
        running.map(|session| session.id.clone()).collect()
    }

    /// Whether the caller is the one who must keep trying to end it.
    pub(super) fn claim_retry(&self, id: &str) -> bool {
        let mut sessions = self.0.lock_recover();
        let session = sessions.iter_mut().find(|session| session.id == id);
        session.is_some_and(|session| !std::mem::replace(&mut session.retrying, true))
    }
}
