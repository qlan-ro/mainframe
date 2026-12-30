//! Text a person reads before signing: nothing in it may be invisible or
//! change the direction of what stands next to it.

/// Unicode format characters, and others that draw nothing: line separators,
/// fillers and variation selectors.
const UNSEEN: &[(char, char)] = &[
    ('\u{ad}', '\u{ad}'),
    ('\u{34f}', '\u{34f}'),
    ('\u{600}', '\u{605}'),
    ('\u{61c}', '\u{61c}'),
    ('\u{6dd}', '\u{6dd}'),
    ('\u{70f}', '\u{70f}'),
    ('\u{890}', '\u{891}'),
    ('\u{8e2}', '\u{8e2}'),
    ('\u{115f}', '\u{1160}'),
    ('\u{17b4}', '\u{17b5}'),
    ('\u{180b}', '\u{180f}'),
    ('\u{200b}', '\u{200f}'),
    ('\u{2028}', '\u{202e}'),
    ('\u{2060}', '\u{206f}'),
    ('\u{2800}', '\u{2800}'),
    ('\u{3164}', '\u{3164}'),
    ('\u{fe00}', '\u{fe0f}'),
    ('\u{feff}', '\u{feff}'),
    ('\u{ffa0}', '\u{ffa0}'),
    ('\u{fff0}', '\u{fffb}'),
    ('\u{110bd}', '\u{110bd}'),
    ('\u{110cd}', '\u{110cd}'),
    ('\u{13430}', '\u{1343f}'),
    ('\u{1bca0}', '\u{1bca3}'),
    ('\u{1d173}', '\u{1d17a}'),
    ('\u{e0000}', '\u{e0fff}'),
];

pub(super) fn is_unseen(c: char) -> bool {
    c.is_control() || UNSEEN.iter().any(|(from, to)| (*from..=*to).contains(&c))
}

/// A space that is not the ordinary one. It looks like it, or like nothing.
pub(super) fn is_odd_space(c: char) -> bool {
    c != ' ' && c.is_whitespace()
}

/// A name chosen elsewhere, without what is unseen in it and with ordinary
/// spaces only; `id` when nothing is left.
pub(super) fn shown(name: &str, id: &str) -> String {
    let seen = name.chars().filter(|c| !is_unseen(*c));
    let seen: String = seen
        .map(|c| if is_odd_space(c) { ' ' } else { c })
        .collect();
    if seen.trim().is_empty() {
        id.to_string()
    } else {
        seen
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_foreign_name_loses_what_is_unseen_and_is_never_blank() {
        for (name, expected) in [
            ("Phone", "Phone"),
            ("My\u{202e}enohP", "MyenohP"),
            ("\u{200b}\u{2066} \n", "id-1"),
            ("", "id-1"),
            ("\u{2800}\u{3000}", "id-1"),
            ("My\u{a0}Phone\u{2800}", "My Phone"),
        ] {
            assert_eq!(shown(name, "id-1"), expected, "{name:?}");
        }
    }
}
