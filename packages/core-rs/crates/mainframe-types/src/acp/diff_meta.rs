//! `DiffMeta`: a [`Diff`](super::tool_call::Diff)'s `_meta`, held typed when
//! it is the daemon's own fidelity payload so the encoded item (and the
//! revision log that keeps it) shares the result's file text and hunks
//! instead of copying them into a `serde_json::Value`.
//!
//! The wire form is unchanged: `Fidelity` serializes byte-for-byte as
//! `json!({ "_mainframe.dev": structured_diff })` did. Without serde_json's
//! `preserve_order` feature a `Value` object writes its keys in sorted order,
//! so this serializer writes every object's keys sorted too. Unknown metadata
//! stays in `Other`, and the two forms compare equal when their JSON does.

use serde::ser::{SerializeMap, Serializer};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use super::extensions::{MAINFRAME_META_NAMESPACE, StructuredDiff};
use crate::chat::DiffHunk;

#[derive(Debug, Clone)]
pub enum DiffMeta {
    /// `{ "_mainframe.dev": StructuredDiff }`, as the encoder builds it.
    Fidelity(StructuredDiff),
    /// Any other `_meta` value, as received.
    Other(Value),
}

impl DiffMeta {
    /// The meta as a JSON value (copies a `Fidelity` payload).
    pub fn to_value(&self) -> Value {
        match self {
            Self::Fidelity(diff) => serde_json::json!({ MAINFRAME_META_NAMESPACE: diff }),
            Self::Other(value) => value.clone(),
        }
    }
}

impl PartialEq for DiffMeta {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Fidelity(a), Self::Fidelity(b)) => a == b,
            (Self::Other(a), Self::Other(b)) => a == b,
            _ => self.to_value() == other.to_value(),
        }
    }
}

impl Serialize for DiffMeta {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Fidelity(diff) => {
                let mut map = serializer.serialize_map(Some(1))?;
                map.serialize_entry(MAINFRAME_META_NAMESPACE, &SortedDiff(diff))?;
                map.end()
            }
            Self::Other(value) => value.serialize(serializer),
        }
    }
}

impl<'de> Deserialize<'de> for DiffMeta {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        Ok(match decode_fidelity(&value) {
            Some(diff) => Self::Fidelity(diff),
            None => Self::Other(value),
        })
    }
}

fn decode_fidelity(value: &Value) -> Option<StructuredDiff> {
    let envelope = value.as_object()?;
    let payload = envelope.get(MAINFRAME_META_NAMESPACE)?;
    let fields = payload.as_object()?;
    let hunks = fields.get("structuredPatch")?.as_array()?;
    // Preserve fields that the typed serializer would drop.
    if envelope.len() != 1
        || fields.iter().any(|(key, value)| match key.as_str() {
            "structuredPatch" => false,
            "originalFile" | "modifiedFile" => !value.is_string(),
            _ => true,
        })
        || hunks
            .iter()
            .any(|hunk| hunk.as_object().is_none_or(|fields| fields.len() != 5))
    {
        return None;
    }
    StructuredDiff::deserialize(payload).ok()
}

/// `StructuredDiff` with its keys in sorted order.
struct SortedDiff<'a>(&'a StructuredDiff);

impl Serialize for SortedDiff<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        // Destructured so a new field fails to compile here.
        let StructuredDiff {
            structured_patch,
            original_file,
            modified_file,
        } = self.0;
        let mut map = serializer.serialize_map(None)?;
        if let Some(text) = modified_file {
            map.serialize_entry("modifiedFile", text)?;
        }
        if let Some(text) = original_file {
            map.serialize_entry("originalFile", text)?;
        }
        let hunks: Vec<SortedHunk<'_>> = structured_patch.iter().map(SortedHunk).collect();
        map.serialize_entry("structuredPatch", &hunks)?;
        map.end()
    }
}

/// `DiffHunk` with its keys in sorted order.
struct SortedHunk<'a>(&'a DiffHunk);

impl Serialize for SortedHunk<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let DiffHunk {
            old_start,
            old_lines,
            new_start,
            new_lines,
            lines,
        } = self.0;
        let mut map = serializer.serialize_map(Some(5))?;
        map.serialize_entry("lines", lines)?;
        map.serialize_entry("newLines", new_lines)?;
        map.serialize_entry("newStart", new_start)?;
        map.serialize_entry("oldLines", old_lines)?;
        map.serialize_entry("oldStart", old_start)?;
        map.end()
    }
}

#[cfg(test)]
#[path = "diff_meta_tests.rs"]
mod tests;
