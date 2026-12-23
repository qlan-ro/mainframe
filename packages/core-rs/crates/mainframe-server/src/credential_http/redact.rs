//! Takes a credential out of what a server sent back. A server that echoes
//! the request may write the value in any of the usual encodings, or mix them.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD_NO_PAD;
use zeroize::Zeroizing;

use super::needle::Needle;

const REMOVED: &str = "[credential removed]";
/// The longest usual way to write one byte: `&#x0041;`, `\u0041`, `%2541`.
const LONGEST_ENCODING: usize = 8;
/// Shorter pieces of an encoded value appear in ordinary text.
const SHORTEST_PIECE: usize = 6;

pub(super) struct Redactor {
    plain: Vec<Needle>,
    base64: Vec<Needle>,
    /// The bytes of the longest secret.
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
    pub(super) fn new<'a>(secrets: impl IntoIterator<Item = &'a str>) -> Self {
        let (mut plain, mut base64, mut longest) = (Vec::new(), Vec::new(), 0);
        for secret in secrets.into_iter().filter(|secret| !secret.is_empty()) {
            longest = longest.max(secret.len());
            plain.push(Needle::new(secret, any_case));
            let encoded = Zeroizing::new(hex::encode(secret));
            if encoded.len() >= SHORTEST_PIECE {
                plain.push(Needle::new(&encoded, any_case));
            }
            base64.extend(base64_pieces(secret));
        }
        Self {
            plain,
            base64,
            longest,
        }
    }

    /// The most bytes one appearance can take.
    pub(super) fn longest(&self) -> usize {
        self.longest * LONGEST_ENCODING + LONGEST_ENCODING
    }

    pub(super) fn clean(&self, text: &str) -> String {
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

fn any_case(byte: u8) -> u8 {
    byte.to_ascii_lowercase()
}

/// The URL-safe alphabet differs in two characters.
fn any_alphabet(byte: u8) -> u8 {
    match byte {
        b'-' => b'+',
        b'_' => b'/',
        byte => byte,
    }
}

/// The part of the encoding that stays the same whatever stands before and
/// after the value, for each of the three positions it can start at.
fn base64_pieces(secret: &str) -> Vec<Needle> {
    [(0, 0), (1, 2), (2, 3)]
        .into_iter()
        .filter_map(|(before, skipped)| {
            let mut padded = Zeroizing::new(vec![0; before]);
            padded.extend(secret.as_bytes());
            let whole = padded.len() * 8 / 6;
            let encoded = Zeroizing::new(STANDARD_NO_PAD.encode(&*padded));
            let piece = encoded.get(skipped..whole)?;
            (piece.len() >= SHORTEST_PIECE).then(|| Needle::new(piece, any_alphabet))
        })
        .collect()
}

#[cfg(test)]
#[path = "redact_tests.rs"]
mod tests;
