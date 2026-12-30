//! Takes a credential out of what a server sent back. A server that echoes
//! the request may write the value in any of the usual encodings, or mix them.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD_NO_PAD;
use zeroize::Zeroizing;

use super::layers::Layers;
use super::needle::{Alphabet, BASE64, HEX, Needle, TEXT};

const REMOVED: &str = "[credential removed]";
/// The longest usual way to write one character: `&#x0041;`, `\u0041`, `%2541`.
const LONGEST_CHARACTER: usize = 8;
/// The same for one byte of the value: two hex digits, each written like that.
const LONGEST_BYTE: usize = 2 * LONGEST_CHARACTER;
/// Shorter pieces of an encoded value appear in ordinary text.
const SHORTEST_PIECE: usize = 6;

type Texts = Vec<Zeroizing<String>>;

pub(super) struct Redactor {
    plain: Vec<Needle>,
    base64: Vec<Needle>,
    layers: Layers,
    /// The most bytes one appearance can take.
    longest: usize,
}

/// The needles that are in one text, and where each starts.
struct Found<'a>(Vec<(&'a Needle, Vec<bool>)>);

impl<'a> Found<'a> {
    fn new(needles: &'a [Needle], text: &[u8]) -> Self {
        let starts = |needle: &'a Needle| (needle, needle.starts(text));
        Self(needles.iter().map(starts).collect())
    }

    /// How long the longest appearance that starts at `at` is.
    fn at(&self, text: &[u8], at: usize) -> Option<usize> {
        let here = self.0.iter().filter(|(_, starts)| starts[at]);
        here.filter_map(|(needle, _)| needle.end(&text[at..])).max()
    }
}

impl Redactor {
    /// `secrets` are the value and every part of it that counts on its own.
    /// `token` is what stands for them in a Basic header.
    pub(super) fn new<'a>(
        secrets: impl IntoIterator<Item = &'a str>,
        token: Option<&'a str>,
    ) -> Self {
        let secrets: Vec<&str> = secrets.into_iter().filter(|s| !s.is_empty()).collect();
        let token = token.map(|token| token.trim_end_matches('='));
        let texts: Texts = secrets.iter().flat_map(|s| as_text(s)).collect();
        let mut hexes: Texts = secrets.iter().filter_map(|s| as_hex(s)).collect();
        let mut base64: Texts = secrets.iter().flat_map(|s| base64_pieces(s)).collect();
        base64.extend(token.map(|token| Zeroizing::new(token.to_string())));
        let longest = secrets.iter().map(|s| s.len() * LONGEST_BYTE).max();
        let longest = longest.max(token.map(|token| token.len() * LONGEST_CHARACTER));
        let plain = needles(&texts, TEXT).chain(needles(&hexes, HEX)).collect();
        let base64_needles = needles(&base64, BASE64).collect();
        // An encoded token is rare, and holding back the whole text is faster.
        hexes.extend(token.and_then(as_hex));
        base64.extend(token.into_iter().flat_map(base64_pieces));
        Self {
            plain,
            base64: base64_needles,
            layers: Layers::new([(TEXT, &texts), (HEX, &hexes), (BASE64, &base64)]),
            longest: longest.unwrap_or_default() + LONGEST_BYTE,
        }
    }

    pub(super) fn longest(&self) -> usize {
        self.longest
    }

    /// `text` without the credential, or `None` when it is in there in a way
    /// that cannot be cut out.
    pub(super) fn shown(&self, text: &str) -> Option<String> {
        let clean = self.clean(text);
        // A mark must not become part of a value around it.
        let hidden = self.layers.hide_a_value(&clean.replace(REMOVED, "\0"));
        (!hidden).then_some(clean)
    }

    fn clean(&self, text: &str) -> String {
        let bytes = text.as_bytes();
        let plain = Found::new(&self.plain, bytes);
        let base64 = Found::new(&self.base64, bytes);
        let mut clean = String::with_capacity(text.len());
        let mut at = 0;
        while let Some(next) = text.get(at..).and_then(|rest| rest.chars().next()) {
            if let Some(used) = plain.at(bytes, at) {
                clean.push_str(REMOVED);
                at += used;
            } else if let Some(used) = base64.at(bytes, at) {
                // The first and last characters around a piece hold bits of
                // the value too, so the whole run goes.
                while clean.ends_with(is_base64) {
                    clean.pop();
                }
                clean.push_str(REMOVED);
                at += used;
                at += text[at..]
                    .find(|c: char| !is_base64(c))
                    .unwrap_or(text.len() - at);
            } else {
                clean.push(next);
                at += next.len_utf8();
            }
        }
        clean
    }
}

fn is_base64(c: char) -> bool {
    c.is_ascii_alphanumeric() || "+/-_=".contains(c)
}

fn needles(texts: &Texts, alphabet: Alphabet) -> impl Iterator<Item = Needle> {
    texts.iter().map(move |text| Needle::new(text, alphabet))
}

/// The secret, and what a server makes of it that takes each byte for a
/// character, as Latin-1 does.
fn as_text(secret: &str) -> Texts {
    let bytewise = (!secret.is_ascii()).then(|| secret.bytes().map(char::from).collect());
    let whole = std::iter::once(secret.to_string());
    whole.chain(bytewise).map(Zeroizing::new).collect()
}

fn as_hex(secret: &str) -> Option<Zeroizing<String>> {
    let hex = Zeroizing::new(hex::encode(secret));
    (hex.len() >= SHORTEST_PIECE).then_some(hex)
}

/// The part of the encoding that stays the same whatever stands before and
/// after the value, for each of the three positions it can start at.
fn base64_pieces(secret: &str) -> Texts {
    [(0, 0), (1, 2), (2, 3)]
        .into_iter()
        .filter_map(|(before, skipped)| {
            let mut padded = Zeroizing::new(vec![0; before]);
            padded.extend(secret.as_bytes());
            let whole = padded.len() * 8 / 6;
            let encoded = Zeroizing::new(STANDARD_NO_PAD.encode(&*padded));
            let piece = encoded.get(skipped..whole)?;
            (piece.len() >= SHORTEST_PIECE).then(|| Zeroizing::new(piece.to_string()))
        })
        .collect()
}

#[cfg(test)]
#[path = "redact_tests.rs"]
mod tests;
