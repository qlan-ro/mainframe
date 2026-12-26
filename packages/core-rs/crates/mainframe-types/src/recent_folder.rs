//! A folder a session ran in, offered where someone picks one.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFolder {
    pub path: String,
    /// When a session last ran there, as `Date.toISOString()` writes it.
    pub last_used_at: String,
}
