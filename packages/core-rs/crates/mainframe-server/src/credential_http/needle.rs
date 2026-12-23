//! Finds a text in every way a server may spell it. All readings are followed
//! at once, one bit for each place in the text looked for, so the work depends
//! on the two lengths and not on what a hostile server wrote.

use std::collections::VecDeque;

use zeroize::Zeroizing;

use super::readings::{WIDEST, readings};

const BITS: usize = u64::BITS as usize;

/// Which bytes count as the same in one kind of text, and which ones may
/// stand inside a value without being part of it.
#[derive(Clone, Copy)]
pub(super) struct Alphabet {
    pub(super) fold: fn(u8) -> u8,
    pub(super) skips: fn(u8) -> bool,
}

/// Any case, broken into lines. A form writes a space as `+`.
pub(super) const TEXT: Alphabet = Alphabet {
    fold: |byte| match byte {
        b'+' => b' ',
        byte => byte.to_ascii_lowercase(),
    },
    skips: |byte| matches!(byte, b'\r' | b'\n'),
};

pub(super) const HEX: Alphabet = Alphabet {
    fold: |byte| byte.to_ascii_lowercase(),
    skips: |byte| byte == b':' || byte.is_ascii_whitespace(),
};

/// The URL-safe alphabet differs in two characters.
pub(super) const BASE64: Alphabet = Alphabet {
    fold: |byte| match byte {
        b'-' => b'+',
        b'_' => b'/',
        byte => byte,
    },
    skips: |byte| byte.is_ascii_whitespace(),
};

/// Bit `n` says that the first `n` bytes looked for are behind.
type Places = Vec<u64>;

pub(super) struct Needle {
    len: usize,
    words: usize,
    alphabet: Alphabet,
    /// For each of the 256 bytes, the places it can follow.
    follows: Zeroizing<Vec<u64>>,
}

fn add(places: &mut [u64], more: &[u64]) {
    for (word, more) in places.iter_mut().zip(more) {
        *word |= more;
    }
}

impl Needle {
    pub(super) fn new(wanted: &str, alphabet: Alphabet) -> Self {
        let words = wanted.len() / BITS + 1;
        let mut follows = Zeroizing::new(vec![0; 256 * words]);
        for (place, byte) in wanted.bytes().enumerate() {
            let row = usize::from((alphabet.fold)(byte)) * words;
            follows[row + place / BITS] |= 1 << (place % BITS);
        }
        Self {
            len: wanted.len(),
            words,
            alphabet,
            follows,
        }
    }

    fn only(&self, place: usize) -> Places {
        let mut places = vec![0; self.words];
        places[place / BITS] = 1 << (place % BITS);
        places
    }

    fn follows(&self, byte: u8) -> &[u64] {
        let row = usize::from((self.alphabet.fold)(byte)) * self.words;
        &self.follows[row..row + self.words]
    }

    /// Adds to `to` where the places in `from` lead over `byte`.
    fn forward(&self, from: &[u64], byte: u8, to: &mut [u64]) {
        let mut carried = 0;
        for ((to, from), follows) in to.iter_mut().zip(from).zip(self.follows(byte)) {
            let moving = from & follows;
            *to |= moving << 1 | carried;
            carried = moving >> (BITS - 1);
        }
        self.stay(from, byte, to);
    }

    /// Adds to `to` the places that lead to those in `from` over `byte`.
    fn backward(&self, from: &[u64], byte: u8, to: &mut [u64]) {
        let follows = self.follows(byte);
        for ((to, from), follows) in to.iter_mut().zip(from).zip(follows) {
            *to |= from >> 1 & follows;
        }
        for ((to, above), follows) in to.iter_mut().zip(&from[1..]).zip(follows) {
            *to |= above << (BITS - 1) & follows;
        }
        self.stay(from, byte, to);
    }

    /// A byte to skip leads from every place but the first to itself.
    fn stay(&self, from: &[u64], byte: u8, to: &mut [u64]) {
        if (self.alphabet.skips)(byte) {
            add(&mut to[1..], &from[1..]);
            to[0] |= from[0] & !1;
        }
    }

    /// For each byte of `text`, whether an appearance starts there.
    pub(super) fn starts(&self, text: &[u8]) -> Vec<bool> {
        let mut starts = vec![false; text.len()];
        let mut after = VecDeque::from(vec![vec![0; self.words]; WIDEST + 1]);
        after[0] = self.only(self.len);
        for at in (0..text.len()).rev() {
            let mut places = after.pop_back().unwrap_or_default();
            places.fill(0);
            places[self.len / BITS] = 1 << (self.len % BITS);
            for reading in readings(&text[at..]) {
                let from = &after[reading.used - 1];
                match reading.bytes() {
                    [byte] => self.backward(from, *byte, &mut places),
                    bytes => add(&mut places, &self.before(from.clone(), bytes)),
                }
            }
            starts[at] = places[0] & 1 == 1;
            after.push_front(places);
        }
        starts
    }

    /// The places that lead to `places` over all of `bytes`.
    fn before(&self, places: Places, bytes: &[u8]) -> Places {
        bytes.iter().rev().fold(places, |places, byte| {
            let mut before = vec![0; self.words];
            self.backward(&places, *byte, &mut before);
            before
        })
    }

    /// Where the longest appearance that starts at the start of `text` ends.
    pub(super) fn end(&self, text: &[u8]) -> Option<usize> {
        let mut ahead = VecDeque::from(vec![vec![0; self.words]; WIDEST + 1]);
        ahead[0] = self.only(0);
        let (whole, last) = (self.len / BITS, 1 << (self.len % BITS));
        let (mut longest, mut reached, mut at) = (None, 0, 0);
        while at <= reached {
            let mut places = ahead.pop_front()?;
            ahead.push_back(vec![0; self.words]);
            if places[whole] & last != 0 {
                longest = Some(at);
                places[whole] &= !last;
            }
            for reading in readings(&text[at..]) {
                let next = self.after(places.clone(), reading.bytes());
                if next.iter().any(|word| *word != 0) {
                    add(&mut ahead[reading.used - 1], &next);
                    reached = reached.max(at + reading.used);
                }
            }
            at += 1;
        }
        longest
    }

    /// Where `places` lead over all of `bytes`.
    fn after(&self, places: Places, bytes: &[u8]) -> Places {
        bytes.iter().fold(places, |places, byte| {
            let mut after = vec![0; self.words];
            self.forward(&places, *byte, &mut after);
            after
        })
    }
}
