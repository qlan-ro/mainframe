//! The voice key and where it is kept.

use std::fmt;
use std::sync::RwLock;

use mainframe_types::sync::RwLockExt as _;
use zeroize::Zeroizing;

const KEY_CHARS: std::ops::RangeInclusive<usize> = 20..=512;

/// Never serialized, never printed, and wiped when dropped.
#[derive(Clone)]
pub struct VoiceKey(Zeroizing<String>);

impl VoiceKey {
    pub fn parse(raw: String) -> Option<Self> {
        let raw = Zeroizing::new(raw);
        let key = raw.trim();
        let valid = KEY_CHARS.contains(&key.len()) && key.bytes().all(|b| b.is_ascii_graphic());
        valid.then(|| Self(Zeroizing::new(key.to_owned())))
    }

    pub(super) fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for VoiceKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("VoiceKey(hidden)")
    }
}

/// The store could not be read or written. It carries no detail, so nothing
/// about the key can travel in it.
#[derive(Debug, thiserror::Error)]
#[error("voice key store unavailable")]
pub struct KeyStoreUnavailable;

/// Where the voice key lives. Called off the async threads, so it may block.
pub trait VoiceKeyStore: Send + Sync {
    fn get(&self) -> Result<Option<VoiceKey>, KeyStoreUnavailable>;
    fn set(&self, key: VoiceKey) -> Result<(), KeyStoreUnavailable>;
    fn clear(&self) -> Result<(), KeyStoreUnavailable>;
}

/// Held for the life of the daemon process and written nowhere.
#[derive(Default)]
pub struct MemoryKeyStore(RwLock<Option<VoiceKey>>);

impl VoiceKeyStore for MemoryKeyStore {
    fn get(&self) -> Result<Option<VoiceKey>, KeyStoreUnavailable> {
        Ok(self.0.read_recover().clone())
    }

    fn set(&self, key: VoiceKey) -> Result<(), KeyStoreUnavailable> {
        *self.0.write_recover() = Some(key);
        Ok(())
    }

    fn clear(&self) -> Result<(), KeyStoreUnavailable> {
        *self.0.write_recover() = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RAW: &str = "sk-test-0123456789abcdefghij";

    #[test]
    fn debug_output_hides_the_key() {
        let key = VoiceKey::parse(RAW.into()).unwrap();
        assert_eq!(format!("{key:?}"), "VoiceKey(hidden)");
        assert_eq!(format!("{:?}", Some(&key)), "Some(VoiceKey(hidden))");
    }

    /// Reading freed memory needs `unsafe`, so this pins the type that wipes on
    /// drop and that the wipe empties the key.
    #[test]
    fn the_key_is_wiped_by_a_zeroizing_owner() {
        fn wipes_on_drop<T: zeroize::ZeroizeOnDrop>(_: &T) {}
        let mut key = VoiceKey::parse(RAW.into()).unwrap();
        wipes_on_drop(&key.0);
        zeroize::Zeroize::zeroize(&mut key.0);
        assert_eq!(key.expose(), "");
    }

    #[test]
    fn only_a_plausible_key_is_accepted() {
        assert_eq!(VoiceKey::parse(format!("  {RAW}\n")).unwrap().expose(), RAW);
        for bad in ["", "short", "sk-test-0123456789\nInjected: header"] {
            assert!(VoiceKey::parse(bad.into()).is_none(), "{bad:?}");
        }
        assert!(VoiceKey::parse("k".repeat(513)).is_none());
    }
}
