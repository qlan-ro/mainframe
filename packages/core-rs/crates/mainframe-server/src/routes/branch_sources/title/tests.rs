use super::*;
use crate::routes::branch_sources::rows::project_rows;
use serde_json::json;

const ASKED: &str = "Refactor the  sign-in page\nand move every provider to the new token flow";

#[test]
fn only_a_title_of_its_own_is_listed_never_words_from_the_conversation() {
    let asked = json!({"id":"q","chatId":"c","type":"user","timestamp":"now",
        "content":[{"type":"text","text":ASKED}]});
    let short = json!({"id":"r","chatId":"c","type":"user","timestamp":"now",
        "content":[{"type":"text","text":"Try again"}]});
    let messages = [asked, short].map(|message| serde_json::from_value(message).unwrap());
    let rows = project_rows(&messages, false).rows;
    let long = "x".repeat(300);
    for (title, listed) in [
        (None, None),
        (Some("  "), None),
        (Some("Untitled (fork)"), None),
        (
            Some("Refactor the sign-in page and move every provider…"),
            None,
        ),
        (
            Some("Refactor the sign-in page and move every… (fork)"),
            None,
        ),
        (Some("Try again"), None),
        (Some("Sign-in refactor"), Some("Sign-in refactor")),
        (
            Some("Sign-in refactor (fork)"),
            Some("Sign-in refactor (fork)"),
        ),
        (Some(&long), Some(&long[..200])),
    ] {
        assert_eq!(listed_title(title, &rows).as_deref(), listed, "{title:?}");
    }
}
