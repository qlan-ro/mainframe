//! The `_meta` half of a revision. ACP applies an upsert's `_meta` by top-level
//! key: an omitted key is kept, a `null` key is removed, any other value
//! replaces that key whole. A chunk's `_meta` belongs to the chunk alone.

use serde_json::{Map, Value};

/// The patch that turns a reader holding `prev` into one holding `new`: omitted
/// when nothing changed, otherwise each changed key with its new value and each
/// dropped key as `null`. Never the bare `null`, which with empty content is
/// the clear frame ([`super::updates::clear_update`]). The encoder only builds
/// object metadata, so a non-object reads as having no keys.
pub(super) fn meta_patch(prev: &Option<Value>, new: &Option<Value>) -> Option<Option<Value>> {
    patch(prev, new, false)
}

/// [`meta_patch`], restating every key `new` holds: lazy tool images find a
/// result's native id in the `_meta` of the frame that carries the result.
pub(super) fn meta_restated(prev: &Option<Value>, new: &Option<Value>) -> Option<Option<Value>> {
    patch(prev, new, true)
}

fn patch(prev: &Option<Value>, new: &Option<Value>, restate: bool) -> Option<Option<Value>> {
    if prev == new && !restate {
        return None;
    }
    let prev = prev.as_ref().and_then(Value::as_object);
    let new = new.as_ref().and_then(Value::as_object);
    let mut patch: Map<String, Value> = new
        .into_iter()
        .flatten()
        .filter(|(key, value)| restate || prev.and_then(|prev| prev.get(*key)) != Some(*value))
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
    let dropped = prev
        .into_iter()
        .flat_map(Map::keys)
        .filter(|key| !new.is_some_and(|new| new.contains_key(*key)));
    for key in dropped {
        patch.insert(key.clone(), Value::Null);
    }
    (!patch.is_empty()).then_some(Some(Value::Object(patch)))
}
