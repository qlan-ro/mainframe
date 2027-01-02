//! The todo row and its enums. Serde names are the wire names: the response
//! object keeps the raw snake_case column names (`project_id`, `order_index`)
//! the Kanban UI reads, and the enum strings double as the stored values.

use mainframe_db::sql_types::FromRow;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;

use crate::PluginError;

/// Tells a known enum value from one passed through as `Other`.
pub(crate) trait KnownValue {
    fn is_known(&self) -> bool;
}

macro_rules! wire_enum {
    ($name:ident { $first:ident => $first_wire:literal $(, $variant:ident => $wire:literal)* $(,)? }) => {
        /// The known values plus `Other`, which carries any other stored string
        /// unchanged: outside writers (the `todos` skill, lane scripts) write
        /// `mainframe.db` directly, so a value this build does not know must survive
        /// a read → serialize → save round trip. Request bodies reject `Other`
        /// (see `input.rs`).
        #[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
        pub(crate) enum $name {
            #[default]
            #[serde(rename = $first_wire)]
            $first,
            $(#[serde(rename = $wire)] $variant,)*
            #[serde(untagged)]
            Other(String),
        }

        impl $name {
            pub(crate) fn as_str(&self) -> &str {
                match self {
                    Self::$first => $first_wire,
                    $(Self::$variant => $wire,)*
                    Self::Other(raw) => raw,
                }
            }
        }

        impl KnownValue for $name {
            fn is_known(&self) -> bool {
                !matches!(self, Self::Other(_))
            }
        }
    };
}

wire_enum!(TodoStatus { Open => "open", InProgress => "in_progress", Done => "done" });
wire_enum!(TodoType {
    Feature => "feature",
    Bug => "bug",
    Enhancement => "enhancement",
    Documentation => "documentation",
    Question => "question",
    WontFix => "wont_fix",
    Duplicate => "duplicate",
    Invalid => "invalid",
});
// Why a done todo was not completed. These three were types once, and an open
// todo may still carry one as its type until it closes (migration 93).
wire_enum!(TodoResolution { WontFix => "wont_fix", Duplicate => "duplicate", Invalid => "invalid" });
wire_enum!(TodoPriority { Medium => "medium", Low => "low", High => "high", Critical => "critical" });

/// Drops a reason stored as the type. Without it, migration 93 closes the todo with that reason.
pub(crate) const DROP_OLD_REASON: &str =
    "type = CASE WHEN type IN ('wont_fix', 'duplicate', 'invalid') THEN 'feature' ELSE type END";

impl TodoType {
    pub(crate) fn is_old_reason(&self) -> bool {
        matches!(self, Self::WontFix | Self::Duplicate | Self::Invalid)
    }
}

impl TodoStatus {
    /// The column label used by the "Moved to …" notification; an unknown
    /// status is shown as stored.
    pub(crate) fn label(&self) -> &str {
        match self {
            Self::Open => "Open",
            Self::InProgress => "In Progress",
            Self::Done => "Done",
            Self::Other(raw) => raw,
        }
    }
}

/// Where in a session the task's words were. It stays on this worker: a task
/// published to GitHub leaves it out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TodoSource {
    pub chat_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    /// What the session was called then.
    pub title: String,
}

impl TodoSource {
    /// `From [Its title](mainframe://…)`, which both an agent and a person can read.
    pub fn line(&self) -> String {
        const KEPT: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_').remove(b'.');
        let part = |text| utf8_percent_encode(text, KEPT);
        let mut name = String::new();
        for c in self.title.chars() {
            if r"\`*_[]<>&~|".contains(c) {
                name.push('\\');
            }
            name.push(c);
        }
        let message = self
            .message_id
            .as_deref()
            .map(|id| format!("?message={}", part(id)))
            .unwrap_or_default();
        format!(
            "From [{name}](mainframe://sessions/{}{message})",
            part(&self.chat_id)
        )
    }
}

/// One `todos` row. Field order matches the table so a fresh database and
/// the wire object list columns identically.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct Todo {
    pub id: String,
    pub number: i64,
    pub project_id: String,
    pub title: String,
    pub body: String,
    pub status: TodoStatus,
    #[serde(rename = "type")]
    pub type_field: TodoType,
    /// Set only on a done todo that was not completed.
    pub resolution: Option<TodoResolution>,
    pub priority: TodoPriority,
    pub labels: Vec<String>,
    pub assignees: Vec<String>,
    pub milestone: Option<String>,
    pub dependencies: Vec<i64>,
    pub order_index: f64,
    pub created_at: String,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<TodoSource>,
}

impl FromRow for Todo {
    type Error = PluginError;

    /// An unknown enum string is kept as `Other` and a malformed JSON column
    /// (historical double-encoded arrays, for example) reads as empty; both
    /// log the todo id, the column and the raw value.
    fn from_row(row: &rusqlite::Row<'_>) -> Result<Self, PluginError> {
        let id: String = row.get("id")?;
        Ok(Self {
            number: row.get("number")?,
            project_id: row.get("project_id")?,
            title: row.get("title")?,
            body: row.get("body")?,
            status: stored_enum(&id, "status", row.get("status")?),
            type_field: stored_enum(&id, "type", row.get("type")?),
            resolution: row
                .get::<_, Option<String>>("resolution")?
                .map(|raw| stored_enum(&id, "resolution", raw)),
            priority: stored_enum(&id, "priority", row.get("priority")?),
            labels: stored_string_array(&id, "labels", row.get("labels")?),
            assignees: stored_string_array(&id, "assignees", row.get("assignees")?),
            milestone: row.get("milestone")?,
            dependencies: stored_json_array(&id, "dependencies", row.get("dependencies")?),
            order_index: row.get("order_index")?,
            created_at: row.get("created_at")?,
            updated_at: row.get("updated_at")?,
            source: row
                .get::<_, Option<String>>("source")?
                .and_then(|raw| serde_json::from_str(&raw).ok()),
            id,
        })
    }
}

/// Every string deserializes (unknown ones as `Other`), so in practice this
/// only reports values this build does not know; the default arm exists for
/// the generic bound.
fn stored_enum<T>(todo_id: &str, column: &str, raw: String) -> T
where
    T: DeserializeOwned + Default + KnownValue,
{
    match serde_json::from_value::<T>(Value::String(raw.clone())) {
        Ok(value) => {
            if !value.is_known() {
                // Outside tools write such values on purpose; every list read
                // would otherwise repeat a warning per todo.
                tracing::debug!(
                    todo_id,
                    column,
                    raw,
                    "unknown stored value, passing it through unchanged"
                );
            }
            value
        }
        Err(err) => {
            tracing::warn!(todo_id, column, raw, error = %err, "unreadable stored value");
            T::default()
        }
    }
}

/// A JSON array column; NULL, `''` and a malformed value (historical
/// double-encoded arrays, for example) read as empty, the last one logged.
pub(crate) fn stored_json_array<T: DeserializeOwned>(
    todo_id: &str,
    column: &str,
    raw: Option<String>,
) -> Vec<T> {
    let Some(raw) = raw.filter(|raw| !raw.is_empty()) else {
        return Vec::new();
    };
    match serde_json::from_str(&raw) {
        Ok(values) => values,
        Err(err) => {
            tracing::warn!(
                todo_id, column, raw, error = %err,
                "malformed JSON column, defaulting to []"
            );
            Vec::new()
        }
    }
}

/// A JSON array of strings, read like [`stored_json_array`]; entries that are
/// not strings are dropped rather than emptying the whole list.
pub(crate) fn stored_string_array(todo_id: &str, column: &str, raw: Option<String>) -> Vec<String> {
    stored_json_array::<Value>(todo_id, column, raw)
        .into_iter()
        .filter_map(|value| match value {
            Value::String(text) => Some(text),
            _ => None,
        })
        .collect()
}
