//! Names and text as the desktop reads them: its `displayText`, the skill
//! matcher's `bare`, and JavaScript's whitespace (`trim`, `\s`).

/// JavaScript's whitespace and line terminators: what `trim` drops and `\s`
/// matches. Rust's `char::is_whitespace` adds U+0085 and lacks U+FEFF.
pub(crate) fn is_js_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

/// JavaScript's line terminators: what `.` never matches.
pub(crate) fn is_line_end(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

pub(crate) fn trim_start_js(text: &str) -> &str {
    text.trim_start_matches(is_js_space)
}

/// The skill matcher's `bare`: `/plugin:skill` → `skill`. Only the first
/// line counts for the prefix, as the desktop's `/^.*:/` reads it.
pub(crate) fn bare(name: &str) -> String {
    let name = name.strip_prefix('/').unwrap_or(name);
    let line = name.find(is_line_end).map_or(name, |end| &name[..end]);
    match line.rfind(':') {
        Some(colon) => name[colon + 1..].to_string(),
        None => name.to_string(),
    }
}

/// The length of an ANSI CSI sequence at the start of `text` (`ESC [`,
/// parameters, intermediates, a final byte), if one is there.
fn escape_len(text: &str) -> Option<usize> {
    let bytes = text.as_bytes();
    if !text.starts_with("\u{1b}[") {
        return None;
    }
    let mut at = 2;
    while at < bytes.len() && (0x30..=0x3f).contains(&bytes[at]) {
        at += 1;
    }
    while at < bytes.len() && (0x20..=0x2f).contains(&bytes[at]) {
        at += 1;
    }
    (at < bytes.len() && (0x40..=0x7e).contains(&bytes[at])).then_some(at + 1)
}

fn is_control(c: char) -> bool {
    matches!(c, '\u{0}'..='\u{1f}' | '\u{7f}'..='\u{9f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

/// The desktop's `displayText`: escape sequences dropped, control and
/// direction characters read as spaces, runs of whitespace as one, trimmed.
pub(crate) fn display_text(text: &str) -> String {
    let mut spaced = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        if let Some(len) = escape_len(rest) {
            rest = &rest[len..];
            continue;
        }
        spaced.push(if is_control(c) { ' ' } else { c });
        rest = &rest[c.len_utf8()..];
    }
    let mut out = String::with_capacity(spaced.len());
    let mut gap = false;
    for c in spaced.chars() {
        if is_js_space(c) {
            gap = true;
            continue;
        }
        if gap && !out.is_empty() {
            out.push(' ');
        }
        gap = false;
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_read_as_the_desktops_regexes_read_them() {
        for (text, shown) in [
            ("  \u{1b}[1mreview\u{1b}[0m \n ", "review"),
            ("a\tb\u{feff}\u{3000}c", "a b c"),
            ("\u{85}x", "x"),
        ] {
            assert_eq!(display_text(text), shown, "{text:?}");
        }
        for (name, skill) in [
            ("/plugin:review", "review"),
            ("a:b:c", "c"),
            ("plain", "plain"),
            ("one\ntwo:three", "one\ntwo:three"),
        ] {
            assert_eq!(bare(name), skill, "{name:?}");
        }
    }
}
