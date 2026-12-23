//! What a few bytes can stand for in the usual encodings. One place often has
//! several readings: `%41` is itself, or an `A`.

/// The most bytes one reading takes: an emoji as `\ud83d\udd11`.
pub(super) const WIDEST: usize = 12;

/// `used` bytes that spell `bytes`.
pub(super) struct Reading {
    pub(super) used: usize,
    bytes: [u8; 4],
    len: usize,
}

impl Reading {
    fn byte(used: usize, byte: u8) -> Self {
        Self {
            used,
            bytes: [byte, 0, 0, 0],
            len: 1,
        }
    }

    fn character((c, used): (char, usize)) -> Self {
        let mut bytes = [0; 4];
        let len = c.encode_utf8(&mut bytes).len();
        Self { used, bytes, len }
    }

    pub(super) fn bytes(&self) -> &[u8] {
        &self.bytes[..self.len]
    }
}

/// Every reading of the start of `text`.
pub(super) fn readings(text: &[u8]) -> impl Iterator<Item = Reading> {
    let first = text.first().copied();
    let percent = |skipped: usize| {
        let byte = text.get(skipped..skipped + 2).and_then(hex_byte)?;
        Some(Reading::byte(skipped + 2, byte))
    };
    let (once, twice, character) = match first {
        Some(b'%') if text[1..].starts_with(b"25") => (percent(1), percent(3), None),
        Some(b'%') => (percent(1), None, None),
        Some(b'\\') => (None, None, escaped(text)),
        Some(b'&') => (None, None, entity(text)),
        _ => (None, None, None),
    };
    let literal = first.map(|byte| Reading::byte(1, byte));
    let character = character.map(Reading::character);
    [literal, once, twice, character].into_iter().flatten()
}

/// `text` with the outermost encoding taken off.
pub(super) fn decoded(text: &[u8]) -> Vec<u8> {
    let mut plain = Vec::with_capacity(text.len());
    let mut at = 0;
    while let Some(reading) = readings(&text[at..]).take(2).last() {
        plain.extend(reading.bytes());
        at += reading.used;
    }
    plain
}

fn hex_byte(digits: &[u8]) -> Option<u8> {
    u8::try_from(number(digits, 16)?).ok()
}

fn number(digits: &[u8], radix: u32) -> Option<u32> {
    // Rust would read `+4` as a number too.
    if !digits.iter().all(u8::is_ascii_hexdigit) {
        return None;
    }
    let digits = std::str::from_utf8(digits).ok()?;
    u32::from_str_radix(digits, radix).ok()
}

/// `\u0041`, `\x41`, `\n` and a character with a backslash before it.
fn escaped(text: &[u8]) -> Option<(char, usize)> {
    Some(match text.get(1)? {
        b'u' => return utf16(text),
        b'x' => (char::from_u32(number(text.get(2..4)?, 16)?)?, 4),
        b'n' => ('\n', 2),
        b'r' => ('\r', 2),
        b't' => ('\t', 2),
        c if c.is_ascii() => (char::from(*c), 2),
        _ => return None,
    })
}

/// `\u0041`, or two of them for a character outside the first 65,536.
fn utf16(text: &[u8]) -> Option<(char, usize)> {
    let unit = |from: usize| {
        let digits = text.get(from..)?.strip_prefix(b"\\u")?.get(..4)?;
        u16::try_from(number(digits, 16)?).ok()
    };
    let units = [Some(unit(0)?), unit(6)];
    let c = char::decode_utf16(units.into_iter().flatten())
        .next()?
        .ok()?;
    Some((c, c.len_utf16() * 6))
}

const NAMES: [(&[u8], char); 34] = [
    (b"amp", '&'),
    (b"lt", '<'),
    (b"gt", '>'),
    (b"quot", '"'),
    (b"apos", '\''),
    (b"sol", '/'),
    (b"bsol", '\\'),
    (b"plus", '+'),
    (b"equals", '='),
    (b"colon", ':'),
    (b"percnt", '%'),
    (b"num", '#'),
    (b"dollar", '$'),
    (b"commat", '@'),
    (b"excl", '!'),
    (b"lpar", '('),
    (b"rpar", ')'),
    (b"ast", '*'),
    (b"comma", ','),
    (b"period", '.'),
    (b"semi", ';'),
    (b"quest", '?'),
    (b"lsqb", '['),
    (b"lbrack", '['),
    (b"rsqb", ']'),
    (b"rbrack", ']'),
    (b"Hat", '^'),
    (b"lowbar", '_'),
    (b"grave", '`'),
    (b"lcub", '{'),
    (b"verbar", '|'),
    (b"rcub", '}'),
    (b"Tab", '\t'),
    (b"NewLine", '\n'),
];

/// An HTML entity: `&amp;`, `&#65;`, `&#x41;`.
fn entity(text: &[u8]) -> Option<(char, usize)> {
    let end = text.iter().take(10).position(|c| *c == b';')?;
    let c = match text.get(1..end)? {
        [b'#', b'x' | b'X', digits @ ..] => char::from_u32(number(digits, 16)?)?,
        [b'#', digits @ ..] => char::from_u32(number(digits, 10)?)?,
        name => NAMES.iter().find(|(known, _)| *known == name)?.1,
    };
    Some((c, end + 1))
}
