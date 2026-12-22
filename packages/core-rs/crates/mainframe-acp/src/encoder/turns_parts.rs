//! The parts of a turn (`turns.rs`): where one starts (a steered prompt, or a
//! reply from a provider turn other than the open one), and what each of its
//! items is to it.

use mainframe_types::acp::extensions::TurnRole;
use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use mainframe_types::transcript_presentation::TURN_GROUP_KEY;
use serde_json::Value;

use super::{Fact, Steps};
use crate::turn_window::{UserContainer, user_container};

/// A turn's containers, read in order.
pub(super) struct Parts {
    /// Per container, each item's part and role; prose that answers is still
    /// `Work` here (`mark_answers`).
    pub roles: Vec<Vec<(u32, TurnRole)>>,
    /// Each part's own steps.
    pub steps: Vec<Steps>,
}

impl Default for Parts {
    fn default() -> Self {
        Self {
            roles: Vec::new(),
            steps: vec![Vec::new()],
        }
    }
}

impl Parts {
    pub fn open(&mut self) {
        self.steps.push(Vec::new());
    }

    /// Read the next container's `items`; `system` when it is a system or
    /// error message.
    pub fn read(&mut self, items: &[Fact], system: bool) {
        let container = self.roles.len();
        let part = self.steps.len() - 1;
        let steps = &mut self.steps[part];
        let role = |(index, &fact): (usize, &Fact)| match fact {
            Fact::Prompt => TurnRole::Prompt,
            _ if system || fact == Fact::Marker => TurnRole::Marker,
            Fact::Ask => {
                steps.push(None);
                TurnRole::Marker
            }
            Fact::Child => TurnRole::Work,
            _ => {
                steps.push(Some((container, index)));
                TurnRole::Work
            }
        };
        let roles = items.iter().enumerate().map(role);
        self.roles
            .push(roles.map(|role| (part as u32, role)).collect());
    }
}

/// Whether `message` (at `offset` in its turn) begins a new part: a steered
/// prompt, or a reply from a provider turn other than the open one. A
/// delivered task result opens a turn of its own (`turn_window::is_turn_start`).
pub(super) fn starts_part(
    message: &DisplayMessage,
    offset: usize,
    open_group: &mut Option<String>,
) -> bool {
    match message.r#type {
        DisplayMessageType::User => match user_container(message) {
            Some(UserContainer::Steered) => offset > 0,
            _ => false,
        },
        DisplayMessageType::Assistant => match group(message) {
            Some(key) => {
                let changed = open_group.as_ref().is_some_and(|open| *open != key);
                *open_group = Some(key);
                changed
            }
            None => false,
        },
        _ => false,
    }
}

/// The provider turn an assistant container belongs to, when known.
fn group(message: &DisplayMessage) -> Option<String> {
    let meta = message.metadata.as_ref()?;
    if let Some(group) = meta.get(TURN_GROUP_KEY).and_then(Value::as_str) {
        return Some(group.to_string());
    }
    meta.get("presentationSources")?
        .get("sources")?
        .as_array()?
        .iter()
        .map(|source| &source["presentation"])
        .find(|p| p.get("parentToolUseId").is_none_or(Value::is_null))
        .and_then(|p| {
            Some(format!(
                "{}:{}",
                p["provider"].as_str()?,
                p["turnId"].as_str()?
            ))
        })
}
