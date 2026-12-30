use std::collections::BTreeMap;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde_json::json;

use super::{MASK, SecretMask};
use crate::credentials::Credentials;

const TOKEN: &str = "ghp_9/Zk\"3+q7Lm";

fn mask() -> SecretMask {
    let mut creds = Credentials::token(TOKEN.to_string());
    creds.refresh_token = Some("ghr_refresh-me".to_string());
    creds.extra = Some(BTreeMap::from([("apiKey".into(), "extra-key-1".into())]));
    SecretMask::new([&creds])
}

#[test]
fn a_stored_value_is_masked_in_every_form_it_can_travel_in() {
    let quoted = json!({ "token": TOKEN }).to_string();
    let basic = |user: &str| format!("Basic {}", STANDARD.encode(format!("{user}:{TOKEN}")));
    let rows = [
        ("as it is", format!("Bearer {TOKEN}, once more {TOKEN}")),
        ("inside JSON", quoted),
        (
            "in a URL",
            "https://x.test/?t=ghp_9%2FZk%223%2Bq7Lm&n=1".into(),
        ),
        ("in a URL, lower case", "?t=ghp_9%2fZk%223%2bq7Lm".into()),
        ("the renewal token", "ghr_refresh-me".into()),
        ("an extra value", "key=extra-key-1;".into()),
        (
            "cut at the end",
            format!("HTTP 400 from x: {}", &TOKEN[..9]),
        ),
        (
            "cut at the start",
            format!("run_command exited 1: {}", &TOKEN[6..]),
        ),
        ("in a Basic header", basic("me")),
        ("in a Basic header, one further", basic("mia")),
        ("in a Basic header, two further", basic("anna")),
    ];
    for (name, text) in rows {
        let masked = mask().text(&text);
        assert!(masked.contains(MASK), "{name}: {masked}");
        for piece in ["Zk", "q7Lm", "refresh-me", "key-1"] {
            assert!(!masked.contains(piece), "{name}: {masked}");
        }
        if let Some(encoded) = masked.strip_prefix("Basic ") {
            let shown = encoded.split(MASK).map(str::len).sum::<usize>();
            assert!(shown <= 12, "{name}: {masked}");
        }
    }
}

#[test]
fn only_the_value_goes() {
    assert_eq!(mask().text("nothing to hide"), "nothing to hide");
    assert_eq!(mask().text(&format!("a {TOKEN} b")), format!("a {MASK} b"));
    let nested = json!({ "list": [{ "t": TOKEN, "n": 1 }], "ok": true });
    let expected = json!({ "list": [{ "t": MASK, "n": 1 }], "ok": true });
    assert_eq!(mask().json(&nested), expected);
    let empty = SecretMask::new([&Credentials::token(String::new())]);
    assert_eq!(empty.text("ab"), "ab");
}
