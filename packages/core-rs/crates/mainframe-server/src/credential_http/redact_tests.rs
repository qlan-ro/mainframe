use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};

use super::*;

const VALUE: &str = "s3cr&t/va+lue=%41~\"é ok";

fn percent(text: &str) -> String {
    utf8_percent_encode(text, NON_ALPHANUMERIC).to_string()
}

#[test]
fn a_value_is_removed_in_every_usual_encoding() {
    let json = serde_json::to_string(VALUE).unwrap();
    let json = json.trim_matches('"').to_string();
    let html = VALUE.replace('&', "&amp;").replace('"', "&quot;");
    for (name, shown) in [
        ("as it is", VALUE.to_string()),
        ("in capitals", VALUE.to_ascii_uppercase()),
        ("percent", percent(VALUE)),
        ("percent, small", percent(VALUE).replace("%2F", "%2f")),
        ("percent twice", percent(&percent(VALUE))),
        ("a form", percent(VALUE).replace("%20", "+")),
        ("JSON", json.clone()),
        ("JSON with escaped slashes", json.replace('/', "\\/")),
        ("JSON in ASCII", json.replace('é', "\\u00e9")),
        ("HTML", html.clone()),
        (
            "HTML with numbers",
            html.replace("&amp;", "&#38;").replace('=', "&#x3D;"),
        ),
        ("two lines", VALUE.replacen("va", "v\r\na", 1)),
        ("hex", hex::encode(VALUE)),
        ("hex in capitals", hex::encode_upper(VALUE)),
    ] {
        let clean = Redactor::new([VALUE]).clean(&format!("<{shown}> stays"));
        assert_eq!(clean, "<[credential removed]> stays", "{name}");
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
