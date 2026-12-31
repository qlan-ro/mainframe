//! The five faces a bot can have. The names are for code only and never shown.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BotFace {
    #[default]
    Pip,
    Nova,
    Milo,
    Dash,
    Sunny,
}

impl BotFace {
    /// In the order that settles a tie.
    pub const ALL: [Self; 5] = [Self::Pip, Self::Nova, Self::Milo, Self::Dash, Self::Sunny];

    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pip => "pip",
            Self::Nova => "nova",
            Self::Milo => "milo",
            Self::Dash => "dash",
            Self::Sunny => "sunny",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|face| face.as_str() == raw)
    }

    /// The face that `used` holds least often.
    #[must_use]
    pub fn least_used(used: &[Self]) -> Self {
        let count = |face: &Self| used.iter().filter(|other| *other == face).count();
        Self::ALL.into_iter().min_by_key(count).unwrap_or_default()
    }
}

/// The face a person picks for a bot.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BotFaceUpdate {
    pub face: BotFace,
}
