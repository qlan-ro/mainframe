//! The Cloud session in the OS keychain, and the lock app instances share while
//! one of them replaces it.
//!
//! - `cloud_session_get({ origin })` → the stored text, or `null` when none is saved
//! - `cloud_session_set({ origin, session })`, `cloud_session_delete({ origin })` → `null`
//! - `cloud_session_lock()` → a hold to pass to `cloud_session_unlock({ hold })`
//! - errors reject with `{ code, message }`; a keychain that refuses a read is
//!   `keychain-unavailable`, never an empty answer

mod lock;
mod vault;

use std::time::Duration;

use tauri::State;

use lock::SharedLock;
use vault::{Keychain, Vault};

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SessionError {
    #[error("The keychain could not be read or changed.")]
    Keychain,
    #[error("Another Mainframe window is still renewing the Cloud session.")]
    Busy,
    #[error("The Cloud session lock could not be opened.")]
    Lock,
    #[error("Not a Cloud address.")]
    Origin,
}

impl serde::Serialize for SessionError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let code = match self {
            Self::Keychain => "keychain-unavailable",
            Self::Busy => "session-busy",
            Self::Lock => "lock-unavailable",
            Self::Origin => "invalid-origin",
        };
        let mut out = serializer.serialize_struct("SessionError", 2)?;
        out.serialize_field("code", code)?;
        out.serialize_field("message", &self.to_string())?;
        out.end()
    }
}

/// How long a renewal waits for another instance, and how long one may hold on.
const WAIT: Duration = Duration::from_secs(20);
const HOLD: Duration = Duration::from_secs(60);

pub struct CloudSession {
    lock: SharedLock,
}

impl CloudSession {
    /// The keychain belongs to the login, so the lock does too: a second
    /// instance with its own data directory still shares both.
    pub fn new() -> Self {
        let dir = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
        let path = dir.join("ro.qlan.mainframe").join("cloud-session.lock");
        Self {
            lock: SharedLock::new(path),
        }
    }

    /// A reloaded page can't release what it held.
    pub fn release_all(&self) {
        self.lock.release_all();
    }
}

fn account(origin: &str) -> Result<&str, SessionError> {
    let url = url::Url::parse(origin).map_err(|_| SessionError::Origin)?;
    if url.origin().ascii_serialization() == origin {
        Ok(origin)
    } else {
        Err(SessionError::Origin)
    }
}

#[tauri::command(async)]
pub fn cloud_session_get(origin: String) -> Result<Option<String>, SessionError> {
    Keychain.read(account(&origin)?)
}

#[tauri::command(async)]
pub fn cloud_session_set(origin: String, session: String) -> Result<(), SessionError> {
    Keychain.write(account(&origin)?, &session)
}

#[tauri::command(async)]
pub fn cloud_session_delete(origin: String) -> Result<(), SessionError> {
    Keychain.delete(account(&origin)?)
}

#[tauri::command]
pub async fn cloud_session_lock(session: State<'_, CloudSession>) -> Result<u64, SessionError> {
    session.lock.acquire(WAIT, HOLD).await
}

#[tauri::command]
pub fn cloud_session_unlock(session: State<'_, CloudSession>, hold: u64) {
    session.lock.release(hold);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sessions_are_filed_under_an_exact_origin() {
        assert_eq!(
            account("https://cloud.example.com"),
            Ok("https://cloud.example.com")
        );
        for bad in [
            "",
            "cloud",
            "https://cloud.example.com/",
            "https://a.example.com/x",
        ] {
            assert_eq!(account(bad), Err(SessionError::Origin), "{bad}");
        }
    }
}
