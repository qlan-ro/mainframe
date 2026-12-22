//! Reading and extending `_meta["_mainframe.dev"]`.

use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use serde_json::{Map, Value};

pub(crate) fn namespace(meta: Option<&Value>) -> Option<&Map<String, Value>> {
    meta?.get(MAINFRAME_META_NAMESPACE)?.as_object()
}

/// The namespace object, created when `meta` has none.
pub(crate) fn namespace_mut(meta: &mut Option<Value>) -> Option<&mut Map<String, Value>> {
    let outer = object_mut(meta.get_or_insert(Value::Null))?;
    object_mut(outer.entry(MAINFRAME_META_NAMESPACE).or_insert(Value::Null))
}

fn object_mut(value: &mut Value) -> Option<&mut Map<String, Value>> {
    if !value.is_object() {
        *value = Value::Object(Map::new());
    }
    value.as_object_mut()
}

/// `meta` with `value`'s keys merged into the namespace. The encoder's parent
/// relation and every per-frame marker share that object, so a marker extends
/// it and never replaces it.
pub(crate) fn merge_namespace(mut meta: Option<Value>, value: Value) -> Value {
    if let (Some(namespace), Value::Object(keys)) = (namespace_mut(&mut meta), value) {
        namespace.extend(keys);
    }
    meta.unwrap_or_default()
}
