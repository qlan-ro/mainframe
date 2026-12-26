//! The words around a search match, short enough for one line of a list.

use mainframe_types::chat_text::with_ellipsis;

/// Characters kept before the match, and from its start on.
const BEFORE: usize = 40;
const FROM_MATCH: usize = 120;

/// Finds a place in a text from its place in the lowercased text, which can
/// be longer. Reads forward only: ask in ascending order.
pub(super) struct Origin<'a> {
    rest: std::str::CharIndices<'a>,
    lowered: usize,
}

impl<'a> Origin<'a> {
    pub(super) fn new(text: &'a str) -> Self {
        Self {
            rest: text.char_indices(),
            lowered: 0,
        }
    }

    pub(super) fn offset(&mut self, lowered: usize) -> usize {
        while self.lowered < lowered {
            let Some((_, c)) = self.rest.next() else {
                break;
            };
            self.lowered += c.to_lowercase().map(char::len_utf8).sum::<usize>();
        }
        self.rest.offset()
    }
}

/// The sentence of `text` that holds the match of `len` characters at `at`,
/// and the next one when it fits. A longer one is cut between words, with an
/// ellipsis. Lines are joined by a space. Also where the match starts in it,
/// in UTF-16 units.
pub(super) fn around(text: &str, at: usize, len: usize) -> (String, usize) {
    #[cfg(test)]
    BUILT.with(|built| built.set(built.get() + 1));
    let (start, cut_before) = start(text, at);
    let (end, cut_after) = end(&text[at..], len);
    let mut snippet = one_line(&text[start..at + end]);
    let mut lead = one_line(&text[start..at]);
    let spaced = text[start..at].ends_with(char::is_whitespace);
    if spaced && !lead.is_empty() && !text[at..].starts_with(char::is_whitespace) {
        lead.push(' ');
    }
    if cut_before {
        snippet.insert(0, '\u{2026}');
        lead.insert(0, '\u{2026}');
    }
    if cut_after {
        snippet = with_ellipsis(&snippet);
    }
    (snippet, lead.encode_utf16().count())
}

#[cfg(test)]
thread_local! {
    /// Snippets this thread's searches have built.
    pub(super) static BUILT: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn sentence_ends(c: char) -> bool {
    matches!(c, '.' | '!' | '?' | '。' | '！' | '？')
}

/// Where the snippet starts, and whether that is inside a sentence.
fn start(text: &str, at: usize) -> (usize, bool) {
    let from = text[..at]
        .char_indices()
        .rev()
        .nth(BEFORE - 1)
        .map_or(0, |(i, _)| i);
    let lead = &text[from..at];
    let mut gaps = lead.char_indices().filter(|(_, c)| c.is_whitespace());
    let sentence = gaps
        .clone()
        .rfind(|(i, c)| *c == '\n' || lead[..*i].ends_with(sentence_ends));
    let after = |(i, c): (usize, char)| from + i + c.len_utf8();
    match sentence.map(after) {
        Some(sentence) => (sentence, false),
        None if from == 0 => (0, false),
        None => (gaps.next().map_or(from, after), true),
    }
}

/// Where the snippet ends in `rest`, which starts with the match, and whether
/// that is inside a sentence.
fn end(rest: &str, len: usize) -> (usize, bool) {
    let Some((limit, _)) = rest.char_indices().nth(FROM_MATCH) else {
        return (rest.len(), false);
    };
    let gaps = || {
        let gaps = rest[..limit].char_indices().skip(len);
        gaps.filter(|(_, c)| c.is_whitespace()).map(|(i, _)| i)
    };
    let sentences = gaps().filter(|i| rest[..*i].ends_with(sentence_ends));
    match sentences.take(2).last() {
        Some(sentence) => (sentence, false),
        None => (gaps().last().unwrap_or(limit), true),
    }
}
