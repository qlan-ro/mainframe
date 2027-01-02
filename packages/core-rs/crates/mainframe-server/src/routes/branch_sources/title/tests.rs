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
    let marked = [
        "Referenced session @session[A]: /tmp/a.jsonl\n\nFix @session[A] bug",
        "\0__MF_SANDBOX_CAPTURE__\n> **Preview captures**\n> - `element1` — selector `nav`\n\nFix the spacing",
        "<mainframe-agent-message from=\"a\" kind=\"launch\">\nReview the diff\n</mainframe-agent-message>",
    ]
    .map(|text| {
        json!({"id":"m","chatId":"c","type":"user","timestamp":"now",
            "content":[{"type":"text","text":text}]})
    });
    let messages = [asked, short]
        .into_iter()
        .chain(marked)
        .map(|message| serde_json::from_value(message).unwrap())
        .collect::<Vec<_>>();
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
        (Some("Fix @session[A] bug"), None),
        (Some("Fix the spacing"), None),
        (Some("Fix the spacing (fork)"), None),
        (Some("Review the diff"), None),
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

#[test]
fn an_attachment_note_does_not_make_a_prompt_a_public_title() {
    let text = "Make it look like this";
    let moved =
        format!("{text}\n[Attachment left behind: first.png]\n[Attachment left behind: next.png]");
    let message = serde_json::from_value(
        json!({"id":"m","chatId":"c","type":"user","timestamp":"now",
        "content":[{"type":"text","text":moved}]}),
    )
    .unwrap();
    let rows = project_rows(&[message], false).rows;
    assert_eq!(listed_title(Some(text), &rows), None);
    assert_eq!(listed_title(Some(&moved.replace('\n', " ")), &rows), None);
}
