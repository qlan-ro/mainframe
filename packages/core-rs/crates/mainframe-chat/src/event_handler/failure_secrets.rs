//! Takes credentials out of one line of error text.
//!
//! Once the line names a credential, only plain words stay. The first other
//! word ends the line, and so does whatever follows a `:` or `=`. What stands
//! before the name, or in a line that names none, goes when it is shaped like
//! a secret.

use mainframe_types::chat_text::with_ellipsis;

#[path = "failure_words.rs"]
mod words;
use words::{counts_tokens, is_number, is_odd, is_opaque, name_in, reads_plain};

const HIDDEN: &str = "\u{2026}";
/// A word of its own between two sentences.
const DASHES: [&str; 6] = ["-", "\u{2013}", "\u{2014}", "\u{b7}", "\u{2022}", "|"];

/// The words of `line` until they pass `limit` characters. The caller cuts the last one.
pub(super) fn without_secrets(line: &str, limit: usize) -> String {
    let mut reader = Reader::default();
    for word in line.split_whitespace() {
        if !reader.read(word) {
            return reader.text();
        }
        if reader.chars > limit + 1 {
            // The unread part may still name a credential.
            reader.hide_doubtful();
            break;
        }
    }
    reader.text()
}

#[derive(Default)]
enum Next {
    #[default]
    Text,
    /// A credential was named.
    Plain,
    /// The word before ended in the separator before a value.
    Value,
    /// The same, for a number of tokens.
    Count,
}

struct Shown {
    text: String,
    doubtful: bool,
}

#[derive(Default)]
struct Reader<'a> {
    shown: Vec<Shown>,
    /// With the space after each word.
    chars: usize,
    next: Next,
    before: &'a str,
    quote: Option<char>,
}

impl<'a> Reader<'a> {
    /// False once the rest of the line has to stay hidden.
    fn read(&mut self, word: &'a str) -> bool {
        let before = std::mem::replace(&mut self.before, word);
        match self.next {
            Next::Text => self.read_text(word, before),
            Next::Plain => self.read_plain(word, 0),
            Next::Count if is_number(word) => {
                self.next = Next::Text;
                self.show(word, false)
            }
            Next::Value | Next::Count => self.end(""),
        }
    }

    fn read_text(&mut self, word: &str, before: &str) -> bool {
        if let Some((scheme, rest)) = word.split_once("://")
            && !scheme.contains('=')
            && name_in(scheme, before).is_none()
        {
            return self.read_address(scheme, rest);
        }
        let equals = word.find('=').unwrap_or(word.len());
        if word[equals..].starts_with("==") {
            self.hide_doubtful();
            return self.end("");
        }
        if let Some(name) = name_in(&word[..equals], before) {
            return self.read_name(word, name.start, name.text);
        }
        if counts_tokens(word, before)
            && let Some(at) = word.find([':', '='])
        {
            return self.read_count(word, at + 1);
        }
        if equals < word.len() && !is_number(&word[equals + 1..]) {
            let name = &word[..equals];
            let hidden = is_odd(name) || is_opaque(name);
            return self.end(if hidden { "" } else { &word[..=equals] });
        }
        let login = word.find(':').zip(word.rfind('@'));
        if is_opaque(word) || login.is_some_and(|(colon, at)| colon < at) {
            return self.show(HIDDEN, false);
        }
        let quoted = self.quoted(word);
        self.show(word, quoted || is_odd(word))
    }

    fn read_name(&mut self, word: &str, start: usize, name: &str) -> bool {
        self.hide_doubtful();
        let prefix = &word[..start];
        if is_odd(prefix) || is_opaque(prefix) {
            return self.end("");
        }
        if is_odd(name) || is_opaque(name) {
            return self.end(prefix);
        }
        self.next = Next::Plain;
        self.read_plain(word, start + name.len())
    }

    fn read_address(&mut self, scheme: &str, rest: &str) -> bool {
        if name_in(rest, "").is_some() {
            self.hide_doubtful();
            self.next = Next::Plain;
        }
        self.show(&format!("{scheme}://{}", address(rest)), false)
    }

    fn read_count(&mut self, word: &str, at: usize) -> bool {
        if at == word.len() {
            self.next = Next::Count;
        } else if !is_number(&word[at..]) {
            return self.end(&word[..at]);
        }
        self.show(word, false)
    }

    /// `word` names the credential up to `from`, or follows the name when that is 0.
    fn read_plain(&mut self, word: &str, from: usize) -> bool {
        let rest = &word[from..];
        let separator = rest.find([':', '=']);
        let text = &rest[..separator.unwrap_or(rest.len())];
        let names = from > 0;
        let nothing = text.is_empty() && (names || separator.is_some());
        let dash = !names && DASHES.contains(&text);
        if !(nothing || dash || reads_plain(text, names)) {
            return self.end(&word[..from]);
        }
        let Some(at) = separator else {
            return self.show(word, false);
        };
        self.next = Next::Value;
        let value = from + at + 1;
        if value < word.len() {
            return self.end(&word[..value]);
        }
        self.show(word, false)
    }

    /// Whether the word is part of a quotation, which a value often is.
    fn quoted(&mut self, word: &str) -> bool {
        let opened = word.trim_start_matches(['(', '[', '\\']);
        let start = opened.chars().next().filter(|c| "\"'`".contains(*c));
        let Some(quote) = self.quote.or(start) else {
            return false;
        };
        let body = if self.quote.is_none() {
            &opened[quote.len_utf8()..]
        } else {
            word
        };
        self.quote = (!body.contains(quote)).then_some(quote);
        true
    }

    fn show(&mut self, text: &str, doubtful: bool) -> bool {
        self.chars += text.chars().count() + 1;
        let text = text.to_owned();
        self.shown.push(Shown { text, doubtful });
        true
    }

    fn end(&mut self, shown: &str) -> bool {
        self.show(&with_ellipsis(shown), false);
        false
    }

    fn hide_doubtful(&mut self) {
        for word in self.shown.iter_mut().filter(|word| word.doubtful) {
            word.text = HIDDEN.to_owned();
        }
    }

    fn text(self) -> String {
        let mut words: Vec<String> = self.shown.into_iter().map(|word| word.text).collect();
        words.dedup_by(|next, word| next == HIDDEN && word == HIDDEN);
        words.join(" ")
    }
}

/// An address without its login and its query, up to the first odd part of its path.
fn address(rest: &str) -> String {
    let after_login = rest.rfind('@').map_or(0, |at| at + 1);
    // An `@` behind the host may stand in the path or the query, so what follows it is no host.
    if rest[..after_login].contains(['/', '?', '#']) {
        return HIDDEN.to_owned();
    }
    let rest = &rest[after_login..];
    let rest = &rest[..rest.find(['?', '#']).unwrap_or(rest.len())];
    let mut parts = rest.split('/');
    let host = parts.next().unwrap_or_default();
    let port = host.split_once(':').map_or("0", |(_, port)| port);
    if is_opaque(host) || !is_number(port.trim_end_matches([')', '"', '\'', ',', '.', ';', ':'])) {
        return HIDDEN.to_owned();
    }
    let mut shown = host.to_owned();
    for part in parts {
        shown.push('/');
        let named = name_in(part, "").is_some();
        if named || part.contains(['=', '%']) || is_opaque(part) || is_odd(part) {
            shown.push_str(HIDDEN);
            break;
        }
        shown.push_str(part);
    }
    shown
}
