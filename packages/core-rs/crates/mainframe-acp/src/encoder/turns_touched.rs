//! Turn-aligned encodings for the paths that encode part of a transcript: a
//! live revision's changed containers and a history range (#467).

use std::ops::Range;

use mainframe_types::display::DisplayMessage;

use super::{EncodedItem, annotate, turn_spans};

/// The turn spans that cover `range`, merged into one span.
pub fn covering(messages: &[DisplayMessage], range: Range<usize>) -> Range<usize> {
    let spans = turn_spans(messages);
    let start = spans
        .iter()
        .find(|span| span.contains(&range.start))
        .map_or(range.start, |span| span.start);
    let last = range.end.saturating_sub(1).max(range.start);
    let end = spans
        .iter()
        .find(|span| span.contains(&last))
        .map_or(range.end, |span| span.end);
    start..end.max(range.end)
}

/// Encode every container of the turns that hold `ordinals`, stamped: what a
/// live revision re-sends when a container changes, since a role can change
/// in any container of its turn (the answer moves as the turn grows).
/// `streaming` lands on the last non-queued container, as `encode_revision`.
pub fn encode_touched(
    messages: &[DisplayMessage],
    ordinals: impl IntoIterator<Item = usize>,
    streaming: Option<mainframe_types::display::StreamingLeafKind>,
) -> Vec<(usize, Vec<EncodedItem>)> {
    let spans = turn_spans(messages);
    let mut touched: Vec<Range<usize>> = Vec::new();
    for ordinal in ordinals {
        if let Some(span) = spans.iter().find(|span| span.contains(&ordinal))
            && !touched.contains(span)
        {
            touched.push(span.clone());
        }
    }
    touched.sort_by_key(|span| span.start);
    let tail = messages.iter().rposition(|m| !super::super::is_queued(m));
    let mut out = Vec::new();
    for span in touched {
        let mut containers: Vec<Vec<EncodedItem>> = span
            .clone()
            .map(|index| {
                let leaf = streaming.filter(|_| Some(index) == tail);
                super::super::encode_container(&messages[index], leaf)
            })
            .collect();
        annotate(messages, span.clone(), &mut containers);
        out.extend(span.zip(containers));
    }
    out
}
