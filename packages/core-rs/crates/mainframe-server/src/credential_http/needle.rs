//! Finds a text in every way a server may spell it. All readings are followed
//! at once, one bit for each place in the text looked for, so the work depends
//! on the two lengths and not on what a hostile server wrote.

use std::collections::VecDeque;

use zeroize::Zeroizing;

use super::readings::{WIDEST, readings};

const BITS: usize = u64::BITS as usize;

/// Maps the bytes that count as the same onto one of them.
pub(super) type Fold = fn(u8) -> u8;

/// Bit `n` says that the first `n` bytes looked for are behind.
type Places = Vec<u64>;

pub(super) struct Needle {
    len: usize,
    words: usize,
    fold: Fold,
    /// For each of the 256 bytes, the places it can follow.
    follows: Zeroizing<Vec<u64>>,
}

/// Long lines may be broken inside a value.
fn is_break(byte: u8) -> bool {
    matches!(byte, b'\r' | b'\n')
}

fn add(places: &mut [u64], more: &[u64]) {
    for (word, more) in places.iter_mut().zip(more) {
        *word |= more;
    }
}

impl Needle {
    pub(super) fn new(wanted: &str, fold: Fold) -> Self {
        let words = wanted.len() / BITS + 1;
        let mut follows = Zeroizing::new(vec![0; 256 * words]);
        for (place, byte) in wanted.bytes().enumerate() {
            let row = usize::from(fold(byte)) * words;
            follows[row + place / BITS] |= 1 << (place % BITS);
        }
        Self {
            len: wanted.len(),
            words,
            fold,
            follows,
        }
    }

    fn only(&self, place: usize) -> Places {
        let mut places = vec![0; self.words];
        places[place / BITS] = 1 << (place % BITS);
        places
    }

    fn follows(&self, byte: u8) -> &[u64] {
        let row = usize::from((self.fold)(byte)) * self.words;
        &self.follows[row..row + self.words]
    }

    /// Where `places` lead over `byte`.
    fn forward(&self, places: &mut [u64], byte: u8) {
        let mut carried = 0;
        for (word, follows) in places.iter_mut().zip(self.follows(byte)) {
            let moving = *word & follows;
            *word = moving << 1 | carried;
            carried = moving >> (BITS - 1);
        }
    }

    /// The places that lead to `places` over `byte`.
    fn backward(&self, places: &mut [u64], byte: u8) {
        let mut carried = 0;
        for (word, follows) in places.iter_mut().zip(self.follows(byte)).rev() {
            let next = *word << (BITS - 1);
            *word = (*word >> 1 | carried) & follows;
            carried = next;
        }
    }

    /// For each byte of `text`, whether an appearance starts there.
    pub(super) fn starts(&self, text: &[u8]) -> Vec<bool> {
        let mut starts = vec![false; text.len()];
        let mut after = VecDeque::from([self.only(self.len)]);
        for at in (0..text.len()).rev() {
            let mut places = if is_break(text[at]) {
                let mut skipped = after[0].clone();
                skipped[0] &= !1;
                skipped
            } else {
                self.only(self.len)
            };
            for reading in readings(&text[at..]) {
                let mut before = after[reading.used - 1].clone();
                for byte in reading.bytes().iter().rev() {
                    self.backward(&mut before, *byte);
                }
                add(&mut places, &before);
            }
            starts[at] = places[0] & 1 == 1;
            after.push_front(places);
            after.truncate(WIDEST);
        }
        starts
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
                let mut next = places.clone();
                for byte in reading.bytes() {
                    self.forward(&mut next, *byte);
                }
                if next.iter().any(|word| *word != 0) {
                    add(&mut ahead[reading.used - 1], &next);
                    reached = reached.max(at + reading.used);
                }
            }
            if text.get(at).copied().is_some_and(is_break) {
                places[0] &= !1;
                add(&mut ahead[0], &places);
                reached = reached.max(at + 1);
            }
            at += 1;
        }
        longest
    }
}
