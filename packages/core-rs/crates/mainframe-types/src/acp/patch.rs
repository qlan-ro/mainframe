//! Serde helper for ACP's patch-field convention (ACP-EVALUATION.md
//! "What to borrow" #1): on an upsert/patch frame, an **omitted** key leaves
//! the field unchanged, `null` clears it, and a value replaces it. A bare
//! `Option<T>` cannot distinguish omitted from explicit `null` — both
//! deserialize to `None` — so patch fields use `Option<Option<T>>` with this
//! module as their `#[serde(with = "patch")]` implementation, paired with
//! `#[serde(default, skip_serializing_if = "patch::is_absent")]`.
//!
//! `default` supplies `None` (omitted) when the key is missing, so
//! the shared `deserialize` only ever runs for a key that *is* present, and
//! therefore only ever needs to distinguish `null` from a value.

use serde::{Serialize, Serializer};

pub use crate::serde_util::double_option as deserialize;

pub(crate) fn is_absent<T>(value: &Option<Option<T>>) -> bool {
    value.is_none()
}

pub fn serialize<T, S>(value: &Option<Option<T>>, serializer: S) -> Result<S::Ok, S::Error>
where
    T: Serialize,
    S: Serializer,
{
    match value {
        Some(inner) => inner.serialize(serializer),
        None => serializer.serialize_none(),
    }
}
