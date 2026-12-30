//! Keychain access behind a trait, so tests never touch a real entry.

use super::SessionError;

/// Apart from the worker tokens, which live under `ro.qlan.mainframe.daemon`.
const SERVICE: &str = "ro.qlan.mainframe.cloud";

pub trait Vault {
    fn entry(&self, account: &str) -> Result<keyring::Entry, keyring::Error>;

    /// `None` only when the keychain answered that nothing is saved.
    fn read(&self, account: &str) -> Result<Option<String>, SessionError> {
        match self.entry(account).and_then(|entry| entry.get_password()) {
            Ok(session) => Ok(Some(session)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(refused("read", &error)),
        }
    }

    fn write(&self, account: &str, session: &str) -> Result<(), SessionError> {
        self.entry(account)
            .and_then(|entry| entry.set_password(session))
            .map_err(|error| refused("write", &error))
    }

    fn delete(&self, account: &str) -> Result<(), SessionError> {
        match self
            .entry(account)
            .and_then(|entry| entry.delete_credential())
        {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(refused("delete", &error)),
        }
    }
}

/// `BadEncoding` carries the stored bytes, so only the kind of error is logged.
fn refused(action: &'static str, error: &keyring::Error) -> SessionError {
    let kind = match error {
        keyring::Error::NoStorageAccess(_) => "no_storage_access",
        keyring::Error::PlatformFailure(_) => "platform_failure",
        keyring::Error::BadEncoding(_) => "bad_encoding",
        _ => "other",
    };
    tracing::error!(action, kind, "cloud session keychain access failed");
    SessionError::Keychain
}

pub struct Keychain;

impl Vault for Keychain {
    fn entry(&self, account: &str) -> Result<keyring::Entry, keyring::Error> {
        keyring::Entry::new(SERVICE, account)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};

    use keyring::credential::CredentialApi;
    use keyring::Error;

    use super::*;

    #[derive(Clone, Default)]
    struct FakeVault {
        saved: Arc<Mutex<HashMap<String, Vec<u8>>>>,
        locked: Arc<Mutex<bool>>,
    }

    struct FakeEntry(FakeVault, String);

    impl FakeEntry {
        fn open(&self) -> Result<std::sync::MutexGuard<'_, HashMap<String, Vec<u8>>>, Error> {
            if *self.0.locked.lock().unwrap() {
                return Err(Error::NoStorageAccess("locked".into()));
            }
            Ok(self.0.saved.lock().unwrap())
        }
    }

    impl CredentialApi for FakeEntry {
        fn set_secret(&self, secret: &[u8]) -> Result<(), Error> {
            self.open()?.insert(self.1.clone(), secret.to_vec());
            Ok(())
        }
        fn get_secret(&self) -> Result<Vec<u8>, Error> {
            self.open()?.get(&self.1).cloned().ok_or(Error::NoEntry)
        }
        fn set_password(&self, password: &str) -> Result<(), Error> {
            self.set_secret(password.as_bytes())
        }
        fn get_password(&self) -> Result<String, Error> {
            String::from_utf8(self.get_secret()?).map_err(|e| Error::BadEncoding(e.into_bytes()))
        }
        fn delete_credential(&self) -> Result<(), Error> {
            self.open()?
                .remove(&self.1)
                .map(|_| ())
                .ok_or(Error::NoEntry)
        }
        fn as_any(&self) -> &dyn std::any::Any {
            self
        }
    }

    impl Vault for FakeVault {
        fn entry(&self, account: &str) -> Result<keyring::Entry, Error> {
            let entry = FakeEntry(self.clone(), account.to_string());
            Ok(keyring::Entry::new_with_credential(Box::new(entry)))
        }
    }

    #[test]
    fn a_keychain_that_refuses_is_never_reported_as_signed_out() {
        let vault = FakeVault::default();
        assert_eq!(vault.read("cloud"), Ok(None));
        vault.write("cloud", "session").unwrap();
        assert_eq!(vault.read("cloud"), Ok(Some("session".into())));

        *vault.locked.lock().unwrap() = true;
        assert_eq!(vault.read("cloud"), Err(SessionError::Keychain));
        assert_eq!(vault.write("cloud", "next"), Err(SessionError::Keychain));
        assert_eq!(vault.delete("cloud"), Err(SessionError::Keychain));

        *vault.locked.lock().unwrap() = false;
        assert_eq!(vault.read("cloud"), Ok(Some("session".into())));
    }

    #[test]
    fn deleting_twice_is_fine_and_leaves_other_addresses_alone() {
        let vault = FakeVault::default();
        vault.write("one", "a").unwrap();
        vault.write("two", "b").unwrap();
        assert_eq!(vault.delete("one"), Ok(()));
        assert_eq!(vault.delete("one"), Ok(()));
        assert_eq!(vault.read("one"), Ok(None));
        assert_eq!(vault.read("two"), Ok(Some("b".into())));
    }
}
