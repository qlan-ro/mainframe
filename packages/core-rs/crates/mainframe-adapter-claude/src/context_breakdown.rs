//! The `categories` of a `get_context_usage` control response: what `/context`
//! shows. CLI 2.1.318 stamps each category with a stable `id` and a `kind`
//! (`used`, `deferred`, `buffer`, `free`); older CLIs send only `name`,
//! `tokens` and `isDeferred`, so the kind falls back to the names the CLI
//! has always used for its reserved and free slices.
use mainframe_types::adapter::{ContextCategory, ContextCategoryKind};
use serde_json::Value;

/// `None` when the response has no categories this build can place.
pub(crate) fn parse_context_breakdown(response: &Value) -> Option<Vec<ContextCategory>> {
    let categories: Vec<ContextCategory> = response
        .get("categories")?
        .as_array()?
        .iter()
        .filter_map(parse_category)
        .collect();
    (!categories.is_empty()).then_some(categories)
}

/// `None` when automatic compaction is off, or when an older CLI does not say.
pub(crate) fn parse_auto_compact_tokens(response: &Value) -> Option<i64> {
    let on = response
        .get("isAutoCompactEnabled")
        .and_then(Value::as_bool)
        == Some(true);
    let tokens = response
        .get("autoCompactThreshold")
        .and_then(Value::as_i64)?;
    (on && tokens > 0).then_some(tokens)
}

fn parse_category(raw: &Value) -> Option<ContextCategory> {
    let label = raw.get("name").and_then(Value::as_str)?.to_string();
    let tokens = raw.get("tokens").and_then(Value::as_f64)?.round() as i64;
    let kind = category_kind(raw, &label)?;
    if tokens <= 0 {
        return None;
    }
    let id = raw
        .get("id")
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())
        .map_or_else(|| slug(&label), str::to_string);
    Some(ContextCategory {
        id,
        label,
        tokens,
        kind,
    })
}

/// Deferred tools are listed by `/context` but take no room in the window, so
/// they are dropped, as is a kind this build does not know: showing either as
/// occupied space would misstate the window.
fn category_kind(raw: &Value, label: &str) -> Option<ContextCategoryKind> {
    match raw.get("kind").and_then(Value::as_str) {
        Some("used") => Some(ContextCategoryKind::Used),
        Some("buffer") => Some(ContextCategoryKind::Buffer),
        Some("free") => Some(ContextCategoryKind::Free),
        Some(_) => None,
        None if raw.get("isDeferred").and_then(Value::as_bool) == Some(true) => None,
        None => Some(match label {
            "Free space" => ContextCategoryKind::Free,
            "Autocompact buffer" | "Compact buffer" => ContextCategoryKind::Buffer,
            _ => ContextCategoryKind::Used,
        }),
    }
}

fn slug(label: &str) -> String {
    let mut out = String::with_capacity(label.len());
    for ch in label.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('_') {
            out.push('_');
        }
    }
    out.trim_matches('_').to_string()
}

#[cfg(test)]
#[path = "context_breakdown_tests.rs"]
mod tests;
