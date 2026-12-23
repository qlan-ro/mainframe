//! Takes a credential out of what a server sent back. A server that echoes
//! the request may write the value in any of the usual encodings, or mix them.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD_NO_PAD;
use mainframe_automations::credentials::SecretValue;

const REMOVED: &str = "[credential removed]";
/// The longest usual way to write one byte: `&#x0041;`, `\u0041`, `%2541`.
const LONGEST_ENCODING: usize = 8;
/// Shorter pieces of an encoded value appear in ordinary text.
const SHORTEST_PIECE: usize = 6;

type Same = fn(u8, u8) -> bool;

pub(super) struct Redactor {
    plain: Vec<SecretValue>,
    hex: Vec<SecretValue>,
    base64: Vec<SecretValue>,
}

impl Redactor {
    /// `secrets` are the value and every part of it that counts on its own.
    pub(super) fn new<'a>(secrets: impl IntoIterator<Item = &'a str>) -> Self {
        let (mut plain, mut hex, mut base64) = (Vec::new(), Vec::new(), Vec::new());
        for secret in secrets.into_iter().filter(|secret| !secret.is_empty()) {
            plain.push(SecretValue::new(secret.into()));
            let encoded = hex::encode(secret);
            if encoded.len() >= SHORTEST_PIECE {
                hex.push(SecretValue::new(encoded));
            }
            base64.extend(base64_pieces(secret));
        }
        Self { plain, hex, base64 }
    }

    /// The most bytes one appearance can take.
    pub(super) fn longest(&self) -> usize {
        let longest = self.plain.iter().map(|secret| secret.expose().len()).max();
        longest.unwrap_or_default() * LONGEST_ENCODING + LONGEST_ENCODING
    }

    pub(super) fn clean(&self, text: &str) -> String {
        let bytes = text.as_bytes();
        let mut clean = String::with_capacity(text.len());
        let mut at = 0;
        while let Some(next) = text.get(at..).and_then(|rest| rest.chars().next()) {
            let rest = &bytes[at..];
            let plain = longest_match(&self.plain, rest, |a, b| a.eq_ignore_ascii_case(&b));
            let hex = longest_match(&self.hex, rest, |a, b| a.eq_ignore_ascii_case(&b));
            if let Some(used) = plain.max(hex) {
                clean.push_str(REMOVED);
                at += used;
            } else if let Some(used) = longest_match(&self.base64, rest, same_base64) {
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

/// The URL-safe alphabet differs in two characters.
fn same_base64(shown: u8, wanted: u8) -> bool {
    shown == wanted || matches!((shown, wanted), (b'-', b'+') | (b'_', b'/'))
}

/// The part of the encoding that stays the same whatever stands before and
/// after the value, for each of the three positions it can start at.
fn base64_pieces(secret: &str) -> Vec<SecretValue> {
    [(0, 0), (1, 2), (2, 3)]
        .into_iter()
        .filter_map(|(before, skipped)| {
            let mut padded = vec![0; before];
            padded.extend(secret.as_bytes());
            let whole = padded.len() * 8 / 6;
            let encoded = STANDARD_NO_PAD.encode(padded);
            let piece = encoded.get(skipped..whole)?;
            (piece.len() >= SHORTEST_PIECE).then(|| SecretValue::new(piece.into()))
        })
        .collect()
}

fn longest_match(secrets: &[SecretValue], text: &[u8], same: Same) -> Option<usize> {
    secrets
        .iter()
        .filter_map(|secret| match_at(text, secret.expose().as_bytes(), same))
        .max()
}

/// How much of `text` spells the whole of `wanted`. Each character may have its
/// own encoding, and long lines may be broken.
fn match_at(text: &[u8], mut wanted: &[u8], same: Same) -> Option<usize> {
    let mut at = 0;
    while !wanted.is_empty() {
        let breaks = |c: &u8| matches!(c, b'\r' | b'\n');
        while at > 0 && text.get(at).is_some_and(breaks) && !breaks(&wanted[0]) {
            at += 1;
        }
        let (used, matched) = step(&text[at..], wanted, same)?;
        at += used;
        wanted = &wanted[matched..];
    }
    Some(at)
}

/// Bytes read from `text` and matched in `wanted`.
fn step(text: &[u8], wanted: &[u8], same: Same) -> Option<(usize, usize)> {
    let first = *text.first()?;
    if first == b'%' {
        for (skipped, doubled) in [(3, true), (1, false)] {
            let byte = text.get(skipped..skipped + 2).and_then(hex_byte);
            let starts = !doubled || text[1..].starts_with(b"25");
            if starts && byte.is_some_and(|byte| same(byte, wanted[0])) {
                return Some((skipped + 2, 1));
            }
        }
    }
    let encoded = match first {
        b'\\' => escaped(text),
        b'&' => entity(text),
        b'+' => Some((' ', 1)),
        _ => None,
    };
    if let Some((c, used)) = encoded {
        let mut buffer = [0; 4];
        let shown = c.encode_utf8(&mut buffer).as_bytes();
        let matches = shown.iter().zip(wanted).all(|(a, b)| same(*a, *b));
        if matches && shown.len() <= wanted.len() {
            return Some((used, shown.len()));
        }
    }
    same(first, wanted[0]).then_some((1, 1))
}

fn hex_byte(digits: &[u8]) -> Option<u8> {
    let digits = std::str::from_utf8(digits).ok()?;
    u8::from_str_radix(digits, 16).ok()
}

fn code_point(digits: &[u8], radix: u32) -> Option<char> {
    let digits = std::str::from_utf8(digits).ok()?;
    char::from_u32(u32::from_str_radix(digits, radix).ok()?)
}

/// `\u0041`, `\x41`, `\n` and a character with a backslash before it.
fn escaped(text: &[u8]) -> Option<(char, usize)> {
    Some(match text.get(1)? {
        b'u' => (code_point(text.get(2..6)?, 16)?, 6),
        b'x' => (code_point(text.get(2..4)?, 16)?, 4),
        b'n' => ('\n', 2),
        b'r' => ('\r', 2),
        b't' => ('\t', 2),
        c if c.is_ascii() => (char::from(*c), 2),
        _ => return None,
    })
}

/// An HTML entity: `&amp;`, `&#65;`, `&#x41;`.
fn entity(text: &[u8]) -> Option<(char, usize)> {
    let end = text.iter().take(10).position(|c| *c == b';')?;
    let c = match text.get(1..end)? {
        b"amp" => '&',
        b"lt" => '<',
        b"gt" => '>',
        b"quot" => '"',
        b"apos" => '\'',
        [b'#', b'x' | b'X', digits @ ..] => code_point(digits, 16)?,
        [b'#', digits @ ..] => code_point(digits, 10)?,
        _ => return None,
    };
    Some((c, end + 1))
}

#[cfg(test)]
#[path = "redact_tests.rs"]
mod tests;
