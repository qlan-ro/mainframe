//! The key that approves credential changes. It is made once, stays in this
//! Mac's keychain and is read only to sign. No command returns it.

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use ed25519_dalek::{Signer, SigningKey};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use super::failure::Failure;

pub type Seed = Zeroizing<[u8; 32]>;

/// Where the private key is kept. `load` answers `None` only when the store
/// said that there is none, so a refused read never leads to a second key.
pub trait KeyStore: Send + Sync {
    fn load(&self) -> Result<Option<Seed>, Failure>;
    fn save(&self, seed: &Seed) -> Result<(), Failure>;
}

pub struct ApprovalKey(SigningKey);

impl ApprovalKey {
    fn from_seed(seed: &Seed) -> Self {
        Self(SigningKey::from_bytes(seed))
    }

    pub fn public_key(&self) -> String {
        STANDARD.encode(self.0.verifying_key().as_bytes())
    }

    pub fn id(&self) -> String {
        hex::encode(Sha256::digest(self.0.verifying_key().as_bytes()))
    }

    pub(super) fn sign(&self, bytes: &[u8]) -> String {
        STANDARD.encode(self.0.sign(bytes).to_bytes())
    }
}

/// The id of a public key as a request carries it, to show it in short.
pub fn key_id(public_key: &str) -> Option<String> {
    let bytes = STANDARD.decode(public_key).ok()?;
    (bytes.len() == 32).then(|| hex::encode(Sha256::digest(bytes)))
}

pub fn existing(store: &dyn KeyStore) -> Result<Option<ApprovalKey>, Failure> {
    Ok(store.load()?.as_ref().map(ApprovalKey::from_seed))
}

/// The stored key, or a new one. What the store holds afterwards counts, so
/// two instances that start together end up with the same key.
pub fn existing_or_new(store: &dyn KeyStore) -> Result<ApprovalKey, Failure> {
    if let Some(key) = existing(store)? {
        return Ok(key);
    }
    let mut seed: Seed = Zeroizing::new([0; 32]);
    getrandom::fill(seed.as_mut_slice()).map_err(|_| Failure::Keychain)?;
    store.save(&seed)?;
    existing(store)?.ok_or(Failure::Keychain)
}

#[cfg(not(target_os = "macos"))]
pub use elsewhere::Unsupported as SystemKeys;
#[cfg(target_os = "macos")]
pub use mac::Keychain as SystemKeys;

#[cfg(target_os = "macos")]
mod mac {
    use super::{Failure, KeyStore, Seed, Zeroizing};

    /// The keychain ties an entry to the app that made it. A build that is not
    /// the release, or that a tool can script, gets a key of its own: it must
    /// not approve for a daemon the released app controls.
    const SERVICE: &str = if cfg!(any(debug_assertions, feature = "mcp-bridge")) {
        "ro.qlan.mainframe.credential-approval.dev"
    } else {
        "ro.qlan.mainframe.credential-approval"
    };
    const ACCOUNT: &str = "signing-key";

    pub struct Keychain;

    fn refused(action: &'static str, error: &keyring::Error) -> Failure {
        // `BadEncoding` would carry the stored bytes, so only the kind is logged.
        let kind = match error {
            keyring::Error::NoStorageAccess(_) => "no_storage_access",
            keyring::Error::PlatformFailure(_) => "platform_failure",
            _ => "other",
        };
        tracing::error!(action, kind, "signing key keychain access failed");
        Failure::Keychain
    }

    impl KeyStore for Keychain {
        fn load(&self) -> Result<Option<Seed>, Failure> {
            let entry = keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| refused("open", &e))?;
            let bytes = match entry.get_secret() {
                Ok(bytes) => Zeroizing::new(bytes),
                Err(keyring::Error::NoEntry) => return Ok(None),
                Err(error) => return Err(refused("read", &error)),
            };
            let seed = <[u8; 32]>::try_from(bytes.as_slice()).map_err(|_| Failure::Keychain)?;
            Ok(Some(Zeroizing::new(seed)))
        }

        fn save(&self, seed: &Seed) -> Result<(), Failure> {
            keyring::Entry::new(SERVICE, ACCOUNT)
                .and_then(|entry| entry.set_secret(seed.as_slice()))
                .map_err(|e| refused("write", &e))
        }
    }
}

/// Approvals are a Mac feature: a Linux secret service hands every entry to
/// any process of the session, so a key there would prove nothing.
#[cfg(not(target_os = "macos"))]
mod elsewhere {
    use super::{Failure, KeyStore, Seed};

    pub struct Unsupported;

    impl KeyStore for Unsupported {
        fn load(&self) -> Result<Option<Seed>, Failure> {
            Err(Failure::MacOnly)
        }

        fn save(&self, _seed: &Seed) -> Result<(), Failure> {
            Err(Failure::MacOnly)
        }
    }
}
