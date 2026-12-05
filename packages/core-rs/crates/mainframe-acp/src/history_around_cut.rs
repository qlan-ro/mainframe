//! `history_around` for a turn-rows connection (#467): whole containers cut
//! like the client holds them before the window is cut from them, and the ids
//! the window reports taken from what it rendered.

use std::collections::HashSet;

use mainframe_types::acp::extensions::HistoryAroundParams;
use mainframe_types::display::DisplayMessage;

use super::Cut;
use crate::history_page::PageOptions;
use crate::{EncodedItem, history_window};

/// Container `at`, its sub-agent cards cut to their last steps when
/// `cut_cards`, as a turn-rows client holds them.
pub(super) fn encode_one(
    messages: &[DisplayMessage],
    at: usize,
    cut_cards: bool,
) -> Vec<EncodedItem> {
    let mut items = history_window::encode_range(messages, None, at, at + 1).remove(0);
    if cut_cards {
        crate::encoder::trim_subagent_steps(&mut items);
    }
    items
}

/// Whether a turn-rows window cuts sub-agent cards: unless it asks for every
/// step, or its target is a step its card does not show (a jump to an
/// earlier step keeps every step, so the target is present).
pub(super) fn cuts_cards(
    options: PageOptions,
    params: &HistoryAroundParams,
    home: &[EncodedItem],
    target: &str,
) -> bool {
    if !options.turn_rows || params.include_descendants == Some(true) {
        return false;
    }
    let mut cut = home.to_vec();
    crate::encoder::trim_subagent_steps(&mut cut);
    cut.iter().any(|item| item.id() == target)
}

/// The window's first and last ids and its context ids, as rendered: the
/// cut's own when the render kept them (always, unless sub-agent cards were
/// cut), else the nearest rendered ones.
pub(super) fn rendered_ids(
    containers: &[Vec<EncodedItem>],
    cut: &Cut,
) -> (Option<String>, Option<String>, Vec<String>) {
    let kept: HashSet<&str> = containers.iter().flatten().map(EncodedItem::id).collect();
    let context: Vec<String> = cut
        .context
        .iter()
        .filter(|id| kept.contains(id.as_str()))
        .cloned()
        .collect();
    let own = |id: &Option<String>| id.clone().filter(|id| kept.contains(id.as_str()));
    let mut ids = containers
        .iter()
        .flatten()
        .map(EncodedItem::id)
        .filter(|id| !context.iter().any(|known| known == id));
    let first = own(&cut.first).or_else(|| ids.next().map(str::to_owned));
    let last = own(&cut.last)
        .or_else(|| ids.next_back().map(str::to_owned))
        .or_else(|| first.clone());
    (first, last, context)
}

/// The target's container as the window holds it, and the target's offset
/// in it: cut when `cut_cards` (the target is kept, `cuts_cards` checked).
pub(super) fn home_as_held(
    messages: &[DisplayMessage],
    index: usize,
    (home, offset): (Vec<EncodedItem>, usize),
    target: &str,
    cut_cards: bool,
) -> (Vec<EncodedItem>, usize) {
    if !cut_cards {
        return (home, offset);
    }
    let home = encode_one(messages, index, true);
    let offset = home
        .iter()
        .position(|item| item.id() == target)
        .unwrap_or(0);
    (home, offset)
}
