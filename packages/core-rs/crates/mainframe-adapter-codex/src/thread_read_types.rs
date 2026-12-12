use crate::item_types::ThreadItem;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadReadTurn {
    pub id: String,
    pub status: String,
    #[serde(deserialize_with = "deserialize_lenient_items")]
    pub items: Vec<ThreadItem>,
    #[serde(flatten)]
    pub timing: crate::presentation_fields::ProviderTiming,
}

/// Deserialize a turn's `items`, dropping any item whose `type` this crate does
/// not know (or whose shape changed) instead of failing the whole `thread/read`.
///
/// `ThreadItem` is an internally-tagged enum with no unknown-variant fallback, so a
/// single unrecognized item (e.g. `contextCompaction` after a compaction, or
/// `subAgentActivity` from multi-agent) would otherwise abort deserialization of the
/// entire transcript and render it empty.
fn deserialize_lenient_items<'de, D>(deserializer: D) -> Result<Vec<ThreadItem>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let raw: Vec<Value> = Vec::deserialize(deserializer)?;
    Ok(raw
        .into_iter()
        .filter_map(|v| {
            let kind = v
                .get("type")
                .and_then(|t| t.as_str())
                .unwrap_or("")
                .to_string();
            match serde_json::from_value::<ThreadItem>(v) {
                Ok(item) => Some(item),
                Err(err) => {
                    tracing::debug!(
                        r#type = kind,
                        error = %err,
                        "skipping unrecognized thread item on history reload"
                    );
                    None
                }
            }
        })
        .collect())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadReadThread {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub turns: Option<Vec<ThreadReadTurn>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forked_from_id: Option<String>,
}

impl ThreadReadThread {
    pub(crate) fn fork_parent(&self, requested: &str) -> Option<&str> {
        self.forked_from_id.as_deref().filter(|id| {
            self.id == requested
                && !id.is_empty()
                && id
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ThreadReadResult {
    pub thread: ThreadReadThread,
}
