//! Process-wide sets of keys with an operation in flight. A held key is
//! released on drop, so a request cancelled mid-flight never locks it out.

use std::sync::LazyLock;

use dashmap::DashMap;
use dashmap::mapref::entry::Entry;

pub(crate) struct InFlight(LazyLock<DashMap<String, ()>>);

impl InFlight {
    pub(crate) const fn new() -> Self {
        Self(LazyLock::new(DashMap::new))
    }

    /// `None` when `key` is already held.
    pub(crate) fn acquire(&'static self, key: &str) -> Option<Held> {
        match self.0.entry(key.to_string()) {
            Entry::Occupied(_) => None,
            Entry::Vacant(slot) => {
                slot.insert(());
                Some(Held {
                    set: self,
                    key: key.to_string(),
                })
            }
        }
    }

    pub(crate) fn is_held(&self, key: &str) -> bool {
        self.0.contains_key(key)
    }
}

pub(crate) struct Held {
    set: &'static InFlight,
    key: String,
}

impl Drop for Held {
    fn drop(&mut self) {
        self.set.0.remove(&self.key);
    }
}
