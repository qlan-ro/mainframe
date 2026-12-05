//! The whole turns a history range covers (#467).

use std::ops::Range;

use mainframe_types::display::DisplayMessage;

use super::turn_spans;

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
