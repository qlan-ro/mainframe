//! Finds a value under several layers of encoding. Where it starts and ends
//! can no longer be told there, only that it is in the text.

use memchr::memmem;
use zeroize::Zeroizing;

use super::needle::Alphabet;
use super::readings::decoded;

/// Ordinary text has two or three. One with more is not worth the time.
const MOST: usize = 8;

type Wanted = Vec<Zeroizing<Vec<u8>>>;

/// What to look for, by the alphabet it is written in.
pub(super) struct Layers(Vec<(Alphabet, Wanted)>);

/// `text` without what the alphabet skips, and with one byte for all that
/// count as the same.
fn flat(text: &[u8], alphabet: &Alphabet) -> Zeroizing<Vec<u8>> {
    let kept = text.iter().filter(|byte| !(alphabet.skips)(**byte));
    Zeroizing::new(kept.map(|byte| (alphabet.fold)(*byte)).collect())
}

impl Layers {
    pub(super) fn new<const N: usize>(wanted: [(Alphabet, &[Zeroizing<String>]); N]) -> Self {
        let every_form = |(alphabet, texts): (Alphabet, &[Zeroizing<String>])| {
            let mut forms: Wanted = texts
                .iter()
                .flat_map(|text| both_forms(text, &alphabet))
                .collect();
            forms.retain(|form| !form.is_empty());
            (alphabet, forms)
        };
        Self(wanted.into_iter().map(every_form).collect())
    }

    /// Whether `text` has a value in any layer, or so many layers that nobody
    /// can tell.
    pub(super) fn hide_a_value(&self, text: &str) -> bool {
        let mut layer = text.as_bytes().to_vec();
        for _ in 0..MOST {
            if self.are_in(&layer) {
                return true;
            }
            let next = decoded(&layer);
            if next == layer {
                return false;
            }
            layer = next;
        }
        true
    }

    fn are_in(&self, text: &[u8]) -> bool {
        self.0.iter().any(|(alphabet, wanted)| {
            let text = flat(text, alphabet);
            let is_in = |wanted: &Zeroizing<Vec<u8>>| memmem::find(&text, wanted).is_some();
            wanted.iter().any(is_in)
        })
    }
}

/// A value can look encoded itself. Decoding a text to the end then decodes
/// the value in it as well.
fn both_forms(text: &str, alphabet: &Alphabet) -> [Zeroizing<Vec<u8>>; 2] {
    let mut bare = Zeroizing::new(text.as_bytes().to_vec());
    for _ in 0..MOST {
        bare = Zeroizing::new(decoded(&bare));
    }
    [flat(text.as_bytes(), alphabet), flat(&bare, alphabet)]
}
