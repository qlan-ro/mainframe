//! Context-window occupancy as an adapter reports it, with the optional
//! per-category breakdown (Claude's `/context`) behind the composer's card.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextUsage {
    pub percentage: f64,
    pub total_tokens: i64,
    pub max_tokens: i64,
    /// What fills the window, in display order. `None` when the adapter has no
    /// breakdown; the daemon keeps it in memory and serves it on request, so it
    /// never rides the per-turn usage frame.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub breakdown: Option<Vec<ContextCategory>>,
    /// Tokens at which the agent compacts by itself. `None` when it does not or has not said.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_compact_tokens: Option<i64>,
}

/// One slice of the context window.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextCategory {
    /// Stable key from the provider (`system_prompt`, `messages`, ...), used
    /// for colour; a provider label with no key gets a slug of its label.
    pub id: String,
    pub label: String,
    pub tokens: i64,
    pub kind: ContextCategoryKind,
}

/// How a category occupies the window: counted toward usage, held back
/// for auto-compaction, or still free.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ContextCategoryKind {
    Used,
    Buffer,
    Free,
}

/// `GET /api/chats/{id}/context-breakdown`: the last breakdown and the totals
/// it was measured with, so a client can tell which turn it belongs to.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextBreakdown {
    pub total_tokens: i64,
    pub max_tokens: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_compact_tokens: Option<i64>,
    pub categories: Vec<ContextCategory>,
}

impl ContextBreakdown {
    /// The breakdown `usage` carries, or `None` when it has none.
    pub fn of(usage: &ContextUsage) -> Option<Self> {
        let categories = usage.breakdown.clone()?;
        Some(Self {
            total_tokens: usage.total_tokens,
            max_tokens: usage.max_tokens,
            auto_compact_tokens: usage.auto_compact_tokens,
            categories,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_breakdown_serializes_to_the_wire_shape() {
        let usage = ContextUsage {
            percentage: 4.4,
            total_tokens: 44_449,
            max_tokens: 1_000_000,
            breakdown: Some(vec![ContextCategory {
                id: "autocompact_buffer".into(),
                label: "Autocompact buffer".into(),
                tokens: 33_000,
                kind: ContextCategoryKind::Buffer,
            }]),
            auto_compact_tokens: None,
        };
        assert_eq!(
            serde_json::to_value(ContextBreakdown::of(&usage)).unwrap(),
            serde_json::json!({
                "totalTokens": 44_449,
                "maxTokens": 1_000_000,
                "categories": [{
                    "id": "autocompact_buffer",
                    "label": "Autocompact buffer",
                    "tokens": 33_000,
                    "kind": "buffer"
                }]
            })
        );
        let without = ContextUsage {
            breakdown: None,
            ..usage
        };
        assert_eq!(ContextBreakdown::of(&without), None);
        assert!(
            serde_json::to_value(&without)
                .unwrap()
                .get("breakdown")
                .is_none()
        );
    }
}
