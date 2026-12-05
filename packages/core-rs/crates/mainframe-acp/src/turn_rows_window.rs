//! Where a window cuts its edge turns (#467): how many of the oldest row's
//! items come before the first one sent, and of the newest row's after the
//! last one sent. Counted on the same ids the window renders: sub-agent steps
//! trimmed, unless the window keeps every step.

use std::ops::Range;

use mainframe_types::acp::extensions::{TurnFacts, TurnOrigin, TurnRow};
use mainframe_types::display::DisplayMessage;
use serde::{Deserialize, Serialize};

use crate::encoder::{self, EncodedItem};
use crate::{history_window, turn_window};

/// Where a window's oldest row starts inside its turn.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeCut {
    /// The turn's items before the first one sent; 0 when the window opens
    /// the turn.
    pub items: usize,
    /// The cut turn is the leading span before the first prompt.
    pub leading: bool,
    /// The cut turn's facts: its first item, which carries them, was not
    /// sent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub facts: Option<TurnFacts>,
}

/// The items a window left out of its edge turns.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Edges {
    pub before: EdgeCut,
    pub after: usize,
}

/// Whether the turn `span` is the leading one: no prompt opens it.
fn leading(messages: &[DisplayMessage], span: &Range<usize>) -> bool {
    span.start == 0
        && !span
            .clone()
            .any(|index| turn_window::is_turn_start(messages, index))
}

fn encode(messages: &[DisplayMessage], span: Range<usize>, trimmed: bool) -> Vec<Vec<EncodedItem>> {
    let mut containers = history_window::encode_range(messages, None, span.start, span.end);
    if trimmed {
        super::trim(&mut containers);
    }
    containers
}

/// The turn holding container `at`, as ids in order, trimmed like the
/// window, and the facts its first item carries.
fn turn_ids(
    messages: &[DisplayMessage],
    at: usize,
    trimmed: bool,
) -> (Vec<String>, Option<TurnFacts>) {
    let span = encoder::turns::covering(messages, at..at + 1);
    let containers = encode(messages, span, trimmed);
    let mut items = containers.iter().flatten();
    let facts = items
        .clone()
        .next()
        .and_then(encoder::turns::stamp_of)
        .and_then(|turn| turn.facts);
    (
        items.by_ref().map(|item| item.id().to_string()).collect(),
        facts,
    )
}

fn first_item(message: &DisplayMessage, trimmed: bool) -> Option<String> {
    let mut items = encoder::encode_container(message, None);
    if trimmed {
        encoder::trim_subagent_steps(&mut items);
    }
    items.first().map(|item| item.id().to_string())
}

/// The items before `first` (an item of container `first.0`) in its turn,
/// and after `last` in its. `trimmed` says whether the window cut sub-agent
/// cards. Only a window that starts inside a turn pays for encoding that turn.
pub fn edges(
    messages: &[DisplayMessage],
    first: (usize, &str),
    last: Option<(usize, &str)>,
    trimmed: bool,
) -> Edges {
    let mut edges = Edges::default();
    if first.0 < messages.len() {
        let span = encoder::turns::covering(messages, first.0..first.0 + 1);
        let opens = span.start == first.0
            && first_item(&messages[first.0], trimmed).as_deref() == Some(first.1);
        if !opens {
            let (ids, facts) = turn_ids(messages, first.0, trimmed);
            edges.before = EdgeCut {
                items: ids.iter().position(|id| id == first.1).unwrap_or(0),
                leading: leading(messages, &span),
                facts,
            };
        }
    }
    if let Some((at, id)) = last.filter(|(at, _)| *at < messages.len()) {
        let (ids, _) = turn_ids(messages, at, trimmed);
        edges.after = ids
            .iter()
            .position(|known| known == id)
            .map_or(0, |position| ids.len() - position - 1);
    }
    edges
}

/// Mark a window's edge rows: the oldest with the items before it (keeping
/// the origin of the turn it cuts: a prompt turn's row lost its prompt, the
/// leading span has none), the newest with the items after it.
pub fn mark_edges(rows: &mut [TurnRow], edges: Edges) {
    if let Some(oldest) = rows.first_mut()
        && edges.before.items > 0
    {
        oldest.items_before = Some(edges.before.items);
        if oldest.facts.is_none() {
            oldest.facts = edges.before.facts;
        }
        oldest.origin = if edges.before.leading {
            TurnOrigin::Leading
        } else {
            TurnOrigin::Prompt
        };
    }
    if let Some(newest) = rows.last_mut()
        && edges.after > 0
    {
        newest.items_after = Some(edges.after);
    }
}
