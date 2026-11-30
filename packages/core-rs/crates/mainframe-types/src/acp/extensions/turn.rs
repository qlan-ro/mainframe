//! Turn-grouped rows (#467): the turn an item belongs to, and the rows the
//! facade sends a client that opts into `turnRows`.
use serde::{Deserialize, Serialize};

/// [`super::ItemMeta::turn`]: where an item sits in its turn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnItemMeta {
    /// The turn's id, `turn:` + the id of its first container.
    pub id: String,
    /// The part of the turn, from 0 at its prompt. A provider turn that
    /// starts by itself (a background task's reply) opens the next one (#526).
    pub part: u32,
    pub role: TurnRole,
}

/// What an item is to its turn.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnRole {
    /// The visible user prompt, and a steered one inside the turn.
    Prompt,
    /// Steps: tool calls, thinking, prose that is not an answer.
    Work,
    /// Markers that stay on the turn's spine (compaction, provider switch, skill loads).
    Marker,
    /// Prose that stays visible outside the turn's fold.
    Answer,
}
