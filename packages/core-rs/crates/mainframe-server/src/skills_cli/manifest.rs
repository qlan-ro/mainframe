//! Parses the `skills` CLI's `list --json` output into [`SkillsCliEntry`]s
//! and merges project+global manifests. No dedup across scopes: the same
//! skill name can be installed at both project and global scope, and the UI
//! needs to show both rows.

use super::{Scope, SkillsCliEntry};

#[derive(serde::Deserialize)]
struct RawEntry {
    name: Option<String>,
    source: Option<String>,
    #[serde(rename = "sourceType")]
    source_type: Option<String>,
    #[serde(rename = "skillPath")]
    skill_path: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum DecodeError {
    #[error("The skills program’s list contained invalid JSON")]
    Json(#[from] serde_json::Error),
    #[error("The skills program’s list was neither an object nor an array")]
    Shape,
    #[error("The skills program’s list exceeded the output limit")]
    Truncated,
}

pub fn parse_entries(raw: &str, scope: Scope) -> Result<Vec<SkillsCliEntry>, DecodeError> {
    use serde_json::Value;
    let (total, entries): (_, Vec<_>) = match serde_json::from_str::<Value>(raw)? {
        Value::Array(items) => (
            items.len(),
            items
                .into_iter()
                .filter_map(|item| entry_from(item, None, scope))
                .collect(),
        ),
        Value::Object(map) => (
            map.len(),
            map.into_iter()
                .filter_map(|(key, item)| entry_from(item, Some(key), scope))
                .collect(),
        ),
        _ => return Err(DecodeError::Shape),
    };
    let skipped = total - entries.len();
    if skipped > 0 {
        tracing::debug!(?scope, skipped, "skipped malformed skills manifest rows");
    }
    Ok(entries)
}

fn entry_from(
    item: serde_json::Value,
    key: Option<String>,
    scope: Scope,
) -> Option<SkillsCliEntry> {
    let Ok(raw) = serde_json::from_value::<RawEntry>(item) else {
        return None;
    };
    let name = raw.name.or(key).filter(|n| !n.is_empty())?;
    Some(SkillsCliEntry {
        name,
        scope,
        source: raw.source,
        source_type: raw.source_type,
        skill_path: raw.skill_path,
    })
}

pub fn merge(project: Vec<SkillsCliEntry>, global: Vec<SkillsCliEntry>) -> Vec<SkillsCliEntry> {
    let mut merged = project;
    merged.extend(global);
    merged
}
