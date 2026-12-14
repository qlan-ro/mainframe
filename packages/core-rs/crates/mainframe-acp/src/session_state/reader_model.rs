//! A model of client-core's update reader (`entity-patches.ts`, `patch.ts`)
//! over the wire JSON, so tests can compare what a client ends up holding.

use std::collections::BTreeMap;

use mainframe_types::acp::extensions::{ITEM_CREATED_META_KEY, MAINFRAME_META_NAMESPACE};
use mainframe_types::acp::update::SessionUpdate;
use serde_json::{Map, Value, json};

/// Upsert content replaces (`null` empties), chunks append and coalesce text,
/// `_meta` patches by top-level key, and a chunk's `_meta` is transient.
#[derive(Default)]
pub(super) struct Reader {
    items: BTreeMap<String, Map<String, Value>>,
}

impl Reader {
    pub(super) fn apply(&mut self, update: &SessionUpdate) {
        let Ok(Value::Object(mut frame)) = serde_json::to_value(update) else {
            panic!("an update serializes to an object");
        };
        let kind = frame.remove("sessionUpdate").unwrap();
        let kind = kind.as_str().unwrap();
        if let Some(entity) = kind.strip_suffix("_chunk") {
            let id = frame.get("messageId").or_else(|| frame.get("compactionId"));
            let key = format!("{entity}:{}", id.unwrap().as_str().unwrap());
            let item = self.items.entry(key).or_default();
            append(item, frame.remove("content").unwrap());
            return;
        }
        let id = frame
            .remove("messageId")
            .or_else(|| frame.remove("toolCallId"))
            .or_else(|| frame.remove("compactionId"));
        let key = format!("{kind}:{}", id.unwrap().as_str().unwrap());
        let meta = frame.remove("_meta");
        if kind != "tool_call_update"
            && frame.get("content") == Some(&json!([]))
            && meta == Some(Value::Null)
        {
            self.items.remove(&key);
            return;
        }
        let item = self.items.entry(key).or_default();
        for (field, value) in frame {
            match value {
                Value::Null if field == "content" => item.insert(field, json!([])),
                Value::Null => item.remove(&field),
                value => item.insert(field, value),
            };
        }
        patch_meta(item, meta);
    }

    /// Held items with the per-frame creation marker taken out.
    pub(super) fn settled(&self) -> BTreeMap<String, Map<String, Value>> {
        let mut items = self.items.clone();
        for item in items.values_mut() {
            let Some(Value::Object(meta)) = item.get_mut("_meta") else {
                continue;
            };
            if let Some(Value::Object(ns)) = meta.get_mut(MAINFRAME_META_NAMESPACE) {
                ns.remove(ITEM_CREATED_META_KEY);
                if ns.is_empty() {
                    meta.remove(MAINFRAME_META_NAMESPACE);
                }
            }
            if meta.is_empty() {
                item.remove("_meta");
            }
        }
        items
    }
}

fn append(item: &mut Map<String, Value>, block: Value) {
    let Value::Array(blocks) = item.entry("content").or_insert_with(|| json!([])) else {
        panic!("content is a list");
    };
    let tail = blocks
        .last_mut()
        .filter(|tail| tail["type"] == "text" && block["type"] == "text");
    match tail {
        Some(tail) => {
            let text = format!(
                "{}{}",
                tail["text"].as_str().unwrap(),
                block["text"].as_str().unwrap()
            );
            tail["text"] = json!(text);
        }
        None => blocks.push(block),
    }
}

fn patch_meta(item: &mut Map<String, Value>, incoming: Option<Value>) {
    match incoming {
        None => {}
        Some(Value::Object(patch)) => {
            let Value::Object(held) = item.entry("_meta").or_insert_with(|| json!({})) else {
                panic!("_meta is an object");
            };
            for (key, value) in patch {
                if value.is_null() {
                    held.remove(&key);
                } else {
                    held.insert(key, value);
                }
            }
            if held.is_empty() {
                item.remove("_meta");
            }
        }
        Some(_) => {
            item.remove("_meta");
        }
    }
}
