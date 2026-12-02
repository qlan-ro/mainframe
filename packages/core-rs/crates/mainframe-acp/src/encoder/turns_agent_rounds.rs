//! The round of each item of a sub-agent's own transcript (#467), as its
//! card's steps carry it (`turns_scopes.rs`): the agent's first turn and
//! anything before it are round 0, and each later turn (the prompt a resumed
//! agent was given) is the next round.

use mainframe_types::display::DisplayMessage;

use super::super::EncodedItem;
use super::facts::ns;
use super::{stamp, stamp_of, turn_spans};
use crate::turn_window::is_prompt;

/// Stamp `round` on the agent's own items in `containers`, the encoding of
/// `messages[start..]` (one per message), counting rounds over the whole
/// transcript. Items of a nested card keep their own scope's round.
pub fn stamp_agent_rounds(
    messages: &[DisplayMessage],
    start: usize,
    containers: &mut [Vec<EncodedItem>],
) {
    let end = start + containers.len();
    // A round is the agent's own prompt: a turn a delivered result opens is no new round.
    let starts: Vec<bool> = messages.iter().map(is_prompt).collect();
    let mut round = 0u32;
    let mut prompted = false;
    for span in turn_spans(messages) {
        if span.start >= end {
            break;
        }
        if starts[span.clone()].contains(&true) {
            round += u32::from(prompted);
            prompted = true;
        }
        for at in span.start.max(start)..span.end.min(end) {
            for item in &mut containers[at - start] {
                if ns(item).is_some_and(|ns| ns.contains_key("parentToolCallId")) {
                    continue;
                }
                if let Some(mut turn) = stamp_of(item) {
                    turn.round = Some(round);
                    stamp(item, turn);
                }
            }
        }
    }
}
