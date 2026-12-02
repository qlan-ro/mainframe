//! Where a part of a turn starts (`turns.rs`): a steered prompt, or a reply
//! from a provider turn other than the open one.

use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use mainframe_types::transcript_presentation::TURN_GROUP_KEY;
use serde_json::Value;

use crate::turn_window::{UserContainer, user_container};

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
