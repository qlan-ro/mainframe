use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};

use super::*;

const VALUE: &str = "s3cr&t/va+lue=%41~\"é ok";

/// What an agent sees of `text`, or `None` when all of it is held back.
fn shown(value: &str, text: &str) -> Option<String> {
    Redactor::new([value], None).shown(text)
}

fn percent(text: &str) -> String {
    utf8_percent_encode(text, NON_ALPHANUMERIC).to_string()
}

fn json(text: &str) -> String {
    let quoted = serde_json::to_string(text).unwrap();
    quoted[1..quoted.len() - 1].to_string()
}

fn php_json(text: &str) -> String {
    json(text).replace('/', "\\/")
}

fn go_json(text: &str) -> String {
    json(text).replace('&', "\\u0026").replace('<', "\\u003c")
}

fn html(text: &str) -> String {
    let text = text.replace('&', "&amp;").replace('<', "&lt;");
    text.replace('"', "&quot;").replace('\'', "&#x27;")
}

/// Punctuation by the names HTML has for it.
fn html_names(text: &str) -> String {
    let named = |c| match c {
        '&' => "&amp;".to_string(),
        '/' => "&sol;".to_string(),
        '\\' => "&bsol;".to_string(),
        '+' => "&plus;".to_string(),
        '=' => "&equals;".to_string(),
        '%' => "&percnt;".to_string(),
        '"' => "&quot;".to_string(),
        c => c.to_string(),
    };
    text.chars().map(named).collect()
}

/// Each byte taken for a character, as Latin-1 does.
fn bytewise(text: &str) -> String {
    text.bytes().map(char::from).collect()
}

fn broken(text: &str, every: usize, by: &str) -> String {
    let lines = text.as_bytes().chunks(every);
    let lines: Vec<_> = lines.map(|l| std::str::from_utf8(l).unwrap()).collect();
    lines.join(by)
}

/// Every character outside ASCII as `\u` and four digits.
fn ascii_json(json: &str) -> String {
    let mut ascii = String::new();
    for c in json.chars() {
        if c.is_ascii() {
            ascii.push(c);
        } else {
            for unit in c.encode_utf16(&mut [0; 2]) {
                ascii.push_str(&format!("\\u{unit:04x}"));
            }
        }
    }
    ascii
}

#[test]
fn a_value_is_removed_in_every_usual_encoding() {
    for value in [
        VALUE,
        "pa\\\\ss-9fK2x",
        "pa%25ss-9fK2x",
        "a&amp;b-9fK2x",
        "a\u{1f511}b-9fK2x",
    ] {
        let mut lines = value.to_string();
        lines.insert_str(1, "\r\n");
        for (name, encoded) in [
            ("as it is", value.to_string()),
            ("in capitals", value.to_ascii_uppercase()),
            ("percent", percent(value)),
            ("percent, small", percent(value).replace("%2F", "%2f")),
            ("percent twice", percent(&percent(value))),
            ("a form", percent(value).replace("%20", "+")),
            ("JSON", json(value)),
            ("JSON with escaped slashes", php_json(value)),
            ("JSON in ASCII", ascii_json(&json(value))),
            ("HTML", html(value)),
            ("HTML with names", html_names(value)),
            (
                "HTML with numbers",
                html(value).replace("&amp;", "&#38;").replace('=', "&#x3D;"),
            ),
            ("two lines", lines),
            ("hex", hex::encode(value)),
            ("hex in capitals", hex::encode_upper(value)),
            ("hex with colons", broken(&hex::encode(value), 2, ":")),
            ("hex with spaces", broken(&hex::encode(value), 2, " ")),
            ("Latin-1", bytewise(value)),
            ("Latin-1 in ASCII JSON", ascii_json(&json(&bytewise(value)))),
            ("Latin-1, percent", percent(&bytewise(value))),
        ] {
            let clean = shown(value, &format!("<{encoded}> stays"));
            let clean = clean.as_deref();
            assert_eq!(
                clean,
                Some("<[credential removed]> stays"),
                "{value} {name}"
            );
        }
    }
}

#[test]
fn a_value_under_several_encodings_is_not_shown() {
    let slash = "wJalrXUtnFEMI/K7MDENG/bPxRfiCY";
    let amp = "p4ss&w0rd-9fK2x<Z";
    let quote = "p4\"ss\\w0rd-9fK2x";
    let long = "ghp_0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123456789";
    let lines = broken(&STANDARD.encode(format!("user:{long}")), 60, "\r\n");
    for (name, value, encoded) in [
        ("PHP in PHP", slash, php_json(&php_json(slash))),
        ("PHP in JSON", slash, json(&php_json(slash))),
        ("JSON in PHP", slash, php_json(&json(slash))),
        ("JSON in JSON", quote, json(&json(quote))),
        ("JSON four times", quote, json(&json(&json(&json(quote))))),
        ("JSON in HTML", quote, html(&json(quote))),
        ("JSON in percent", quote, percent(&json(quote))),
        ("HTML in Go", amp, go_json(&html(amp))),
        ("HTML in HTML", amp, html(&html(amp))),
        ("HTML in percent", amp, percent(&html(amp))),
        ("Go in Go", amp, go_json(&go_json(amp))),
        ("Go in JSON", amp, json(&go_json(amp))),
        (
            "percent three times",
            slash,
            percent(&percent(&percent(slash))),
        ),
        (
            "percent twice in JSON",
            quote,
            json(&percent(&percent(quote))),
        ),
        ("lines in JSON twice", long, json(&json(&lines))),
        (
            "lines in percent thrice",
            long,
            percent(&percent(&percent(&lines))),
        ),
    ] {
        assert_hidden(value, &encoded, name);
    }
}

#[test]
fn a_value_that_is_hard_to_tell_from_its_encoding_is_not_shown() {
    let (looks, starts) = ("a%41\\u0042b", "n/9fK2x");
    for (name, value, encoded) in [
        ("looks encoded", looks, json(&json(looks))),
        (
            "after a backslash",
            starts,
            php_json(&php_json("\\n/9fK2x")),
        ),
        (
            "too many layers",
            "a/9fK2x",
            format!("%{}2F", "25".repeat(20)),
        ),
    ] {
        assert_hidden(value, &encoded, name);
    }
}

fn assert_hidden(value: &str, encoded: &str, name: &str) {
    let shown = shown(value, &format!("<{encoded}> stays"));
    let safe = |text: &str| text == "<[credential removed]> stays";
    assert!(shown.as_deref().is_none_or(safe), "{name}: {shown:?}");
}

#[test]
fn a_line_break_in_base64_can_be_escaped() {
    let long = "ghp_0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123456789";
    let encoded = STANDARD.encode(format!("user:{long}"));
    for by in [
        "\n", "\r\n", "\n  ", "\\n", "\\r\\n", "%0A", "%0D%0A", "&#10;",
    ] {
        let text = format!("<{}> stays", broken(&encoded, 60, by));
        assert_eq!(
            shown(long, &text).unwrap(),
            "<[credential removed]> stays",
            "{by:?}"
        );
    }
}

/// The server knows the value, so it can write what has the most readings.
#[test]
fn an_answer_made_to_be_slow_is_cleaned_in_time() {
    for (value, filler) in [
        (format!("{}-9fK2x", "%25".repeat(2_000)), "%25"),
        (format!("{}-9fK2x", "\\".repeat(6_000)), "\\"),
        (format!("{}-9fK2x", "a".repeat(6_000)), "a"),
        (format!("a{}b", "\n".repeat(6_000)), "a\n"),
    ] {
        let body = format!("{}{value} stays", filler.repeat(60_000 / filler.len()));
        let started = std::time::Instant::now();
        let clean = shown(&value, &body);
        let removed = |clean: String| clean.ends_with("[credential removed] stays");
        assert!(clean.is_none_or(removed));
        let took = started.elapsed();
        assert!(took < std::time::Duration::from_secs(20), "{took:?}");
    }
}

#[test]
fn a_value_is_removed_from_base64_wherever_it_stands_in_it() {
    for before in ["", "u", "me", "user:", "someone:"] {
        for after in ["", "}", "\"}", " and more"] {
            let whole = format!("{before}{VALUE}{after}");
            for encoded in [
                STANDARD.encode(&whole),
                URL_SAFE_NO_PAD.encode(&whole),
                percent(&STANDARD.encode(&whole)),
            ] {
                let clean = shown(VALUE, &format!("Basic {encoded}")).unwrap();
                let left = clean.strip_prefix("Basic ").unwrap();
                assert!(
                    left.ends_with(REMOVED) || left.starts_with(REMOVED),
                    "{left}"
                );
                assert!(left.len() < REMOVED.len() + 10, "{left}");
            }
        }
    }
}

#[test]
fn other_text_stays_and_every_appearance_goes() {
    let redactor = Redactor::new(["key-123456"], None);
    let text = "{\"id\":\"key-12345\",\"é\":\"100%\",\"path\":\"C:\\\\x\",\"a\":\"&amp;\",\
        \"again\":\"{\\\"b\\\":\\\"\\\\\\\\n &amp;lt; %2520\\\"}\"}";
    assert_eq!(redactor.shown(text).as_deref(), Some(text));
    assert_eq!(
        redactor.shown("key-123456key-123456 KEY-123456").unwrap(),
        "[credential removed][credential removed] [credential removed]"
    );
}

#[test]
fn no_appearance_is_longer_than_announced() {
    let redactor = Redactor::new([VALUE], None);
    let entities =
        |text: &str| -> String { text.bytes().map(|b| format!("&#x{b:04x};")).collect() };
    for encoded in [entities(VALUE), entities(&hex::encode(VALUE))] {
        assert_eq!(redactor.shown(&encoded).as_deref(), Some(REMOVED));
        assert!(encoded.len() <= redactor.longest());
    }
}
