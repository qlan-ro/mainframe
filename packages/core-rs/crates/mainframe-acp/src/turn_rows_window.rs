//! Where a window cuts its edge turns (#467): how many of the oldest row's
//! items come before the first one sent, and of the newest row's after the
//! last one sent. Counted as a rows client holds the turn, sub-agent steps
//! trimmed.

use mainframe_types::display::DisplayMessage;

use crate::encoder::{self, EncodedItem};
use crate::history_window;

/// The items a window left out of its edge turns.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Edges {
    pub before: usize,
    pub after: usize,
}

/// The turn holding container `at`, as ids in order, trimmed like rows.
fn turn_ids(messages: &[DisplayMessage], at: usize) -> Vec<String> {
    let span = encoder::turns::covering(messages, at..at + 1);
    let mut containers = history_window::encode_range(messages, None, span.start, span.end);
    super::trim(&mut containers);
    containers
        .iter()
        .flatten()
        .map(|item| item.id().to_string())
        .collect()
}

fn first_ids(message: &DisplayMessage) -> Vec<EncodedItem> {
    let mut items = encoder::encode_container(message, None);
    encoder::trim_subagent_steps(&mut items);
    items
}

/// The items of container `start`'s turn that come before that container: a
/// window of whole containers starting at `start`. Encodes nothing when
/// `start` opens its turn.
pub fn items_before_container(messages: &[DisplayMessage], start: usize) -> usize {
    if start == 0 || start >= messages.len() {
        return 0;
    }
    let span = encoder::turns::covering(messages, start..start + 1);
    if span.start == start {
        return 0;
    }
    let mut containers = history_window::encode_range(messages, None, span.start, start);
    super::trim(&mut containers);
    containers.iter().map(Vec::len).sum()
}

/// The items before `first` (an item of container `first.0`) in its turn,
/// and after `last` in its. Only a window that starts inside a turn pays
/// for encoding that turn.
pub fn edges(
    messages: &[DisplayMessage],
    first: (usize, &str),
    last: Option<(usize, &str)>,
) -> Edges {
    let mut edges = Edges::default();
    if first.0 < messages.len() {
        let span = encoder::turns::covering(messages, first.0..first.0 + 1);
        let opens = span.start == first.0
            && first_ids(&messages[first.0])
                .first()
                .is_some_and(|item| item.id() == first.1);
        if !opens {
            let ids = turn_ids(messages, first.0);
            edges.before = ids.iter().position(|id| id == first.1).unwrap_or(0);
        }
    }
    if let Some((at, id)) = last.filter(|(at, _)| *at < messages.len()) {
        let ids = turn_ids(messages, at);
        edges.after = ids
            .iter()
            .position(|known| known == id)
            .map_or(0, |position| ids.len() - position - 1);
    }
    edges
}
