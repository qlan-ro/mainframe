use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};

use super::*;

const VALUE: &str = "s3cr&t/va+lue=%41~\"é ok";

fn percent(text: &str) -> String {
    utf8_percent_encode(text, NON_ALPHANUMERIC).to_string()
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
        let json = serde_json::to_string(value).unwrap();
        let json = json[1..json.len() - 1].to_string();
        let html = value.replace('&', "&amp;").replace('"', "&quot;");
        let mut lines = value.to_string();
        lines.insert_str(1, "\r\n");
        for (name, shown) in [
            ("as it is", value.to_string()),
            ("in capitals", value.to_ascii_uppercase()),
            ("percent", percent(value)),
            ("percent, small", percent(value).replace("%2F", "%2f")),
            ("percent twice", percent(&percent(value))),
            ("a form", percent(value).replace("%20", "+")),
            ("JSON", json.clone()),
            ("JSON with escaped slashes", json.replace('/', "\\/")),
            ("JSON in ASCII", ascii_json(&json)),
            ("HTML", html.clone()),
            (
                "HTML with numbers",
                html.replace("&amp;", "&#38;").replace('=', "&#x3D;"),
            ),
            ("two lines", lines),
            ("hex", hex::encode(value)),
            ("hex in capitals", hex::encode_upper(value)),
        ] {
            let clean = Redactor::new([value]).clean(&format!("<{shown}> stays"));
            assert_eq!(clean, "<[credential removed]> stays", "{value} {name}");
        }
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
        let clean = Redactor::new([value.as_str()]).clean(&body);
        assert!(clean.ends_with("[credential removed] stays"));
        assert!(!clean.contains("9fK2x"));
        let took = started.elapsed();
        assert!(took < std::time::Duration::from_secs(20), "{took:?}");
    }
}

#[test]
fn a_value_is_removed_from_base64_wherever_it_stands_in_it() {
    for before in ["", "u", "me", "user:", "someone:"] {
        for after in ["", "}", "\"}", " and more"] {
            let whole = format!("{before}{VALUE}{after}");
            for shown in [
                STANDARD.encode(&whole),
                URL_SAFE_NO_PAD.encode(&whole),
                percent(&STANDARD.encode(&whole)),
            ] {
                let clean = Redactor::new([VALUE]).clean(&format!("Basic {shown}"));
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
    let redactor = Redactor::new(["key-123456"]);
    let text = "{\"id\":\"key-12345\",\"é\":\"100%\",\"path\":\"C:\\\\x\",\"a\":\"&amp;\"}";
    assert_eq!(redactor.clean(text), text);
    assert_eq!(
        redactor.clean("key-123456key-123456 KEY-123456"),
        "[credential removed][credential removed] [credential removed]"
    );
}

#[test]
fn no_appearance_is_longer_than_announced() {
    let redactor = Redactor::new([VALUE]);
    let entities: String = VALUE.bytes().map(|b| format!("&#x{b:04x};")).collect();
    assert!(entities.len() <= redactor.longest());
}
