//! A reconnect's incremental replay for a turn-rows connection (#467): the
//! changed items cut like every other row path, and the turns whose state the
//! client may hold stale.

use std::collections::{HashMap, HashSet};

use mainframe_types::acp::update::SessionUpdate;

use super::{Trimmed, item_frame, touched_turns};
use crate::encoder::EncodedItem;
use crate::session_state::updates::create_update;

/// The transcript's turns in order, from a per-container encoding.
pub fn turn_order(containers: &[Vec<EncodedItem>]) -> Vec<String> {
    let mut order: Vec<String> = Vec::new();
    for turn in containers
        .iter()
        .flatten()
        .filter_map(crate::encoder::turns::stamp_of)
    {
        if order.last() != Some(&turn.id) {
            order.push(turn.id);
        }
    }
    order
}

/// The turns a reconnect re-stamps: every turn from the one before the oldest
/// turn `updates` touch through the last turn. A turn the client last saw
/// running or waiting is either the last turn or the one a newer turn took
/// over from, so the client never keeps a state the hub has moved past —
/// even when that turn ended without changing an item. With no changed item
/// it is the last turn alone.
pub fn restamped_turns(updates: &[SessionUpdate], order: &[String]) -> Vec<String> {
    let touched = touched_turns(updates);
    let first = touched
        .iter()
        .filter_map(|turn| order.iter().position(|known| known == turn))
        .min();
    let from = match first {
        Some(index) => index.saturating_sub(1),
        None => order.len().saturating_sub(1),
    };
    let mut turns: Vec<String> = order[from..].to_vec();
    for turn in touched {
        if !turns.contains(&turn) {
            turns.push(turn);
        }
    }
    turns
}

fn parent_of(item: &EncodedItem) -> Option<&str> {
    let meta = match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta.as_ref()?,
    };
    meta.get(mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE)?
        .get("parentToolCallId")?
        .as_str()
}

/// Each card holding more steps than it shows with anything under it in
/// `updates`, and the position of the first frame of its own or under it.
fn cards_to_send(
    updates: &[SessionUpdate],
    whole: &[Vec<EncodedItem>],
    trimmed: &Trimmed,
) -> Vec<(usize, String)> {
    let parents: HashMap<&str, &str> = whole
        .iter()
        .flatten()
        .filter_map(|item| Some((item.id(), parent_of(item)?)))
        .collect();
    let card_above = |id: &str| -> Option<String> {
        let mut at = parents.get(id).copied();
        while let Some(parent) = at {
            if trimmed.earlier.contains(parent) {
                return Some(parent.to_string());
            }
            at = parents.get(parent).copied();
        }
        None
    };
    let mut cards: Vec<(usize, String)> = Vec::new();
    for (index, update) in updates.iter().enumerate() {
        let Some((id, _)) = item_frame(update) else {
            continue;
        };
        let card = trimmed
            .earlier
            .contains(id)
            .then(|| id.to_string())
            .or_else(|| card_above(id));
        if let Some(card) = card
            && !cards.iter().any(|(_, known)| *known == card)
        {
            cards.push((index, card));
        }
    }
    cards
}

/// Cut a reconnect's changed items as [`super::trim`] cut `cut` from
/// `whole`: a dropped step's frame goes, and a card that holds more steps
/// than it shows is sent whole from `cut` (marked `subagentEarlierSteps`)
/// whenever anything under it changed, so the client's card says so.
/// `previews` are the ids sent as result previews.
pub fn trim_changed(
    updates: &mut Vec<SessionUpdate>,
    whole: &[Vec<EncodedItem>],
    cut: &[Vec<EncodedItem>],
    trimmed: &Trimmed,
    previews: &HashSet<String>,
) {
    if trimmed.is_empty() {
        return;
    }
    let cards = cards_to_send(updates, whole, trimmed);
    let whole_cards: HashMap<&str, &EncodedItem> = cut
        .iter()
        .flatten()
        .filter(|item| cards.iter().any(|(_, card)| card == item.id()))
        .map(|item| (item.id(), item))
        .collect();
    for (at, card) in cards.iter().rev() {
        let Some(item) = whole_cards.get(card.as_str()) else {
            continue;
        };
        let frame = if previews.contains(card) {
            create_update(&crate::replay_previews::preview_item(item))
        } else {
            create_update(item)
        };
        let existing = updates
            .iter()
            .position(|update| item_frame(update).is_some_and(|(id, _)| id == card));
        match existing {
            Some(index) => updates[index] = frame,
            None => updates.insert(*at, frame),
        }
    }
    updates.retain(|update| item_frame(update).is_none_or(|(id, _)| !trimmed.dropped.contains(id)));
}
