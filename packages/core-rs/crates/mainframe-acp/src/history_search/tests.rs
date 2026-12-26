use serde_json::json;

use super::*;

/// A message with an image between each two of its texts.
fn message(id: &str, texts: &[&str]) -> DisplayMessage {
    let mut blocks = Vec::new();
    for text in texts {
        blocks.push(json!({"type":"text","text":text}));
        blocks.push(json!({"type":"image","mediaType":"image/png","data":"AA=="}));
    }
    serde_json::from_value(
        json!({"id":id,"chatId":"c","type":"user","timestamp":"now","content":blocks}),
    )
    .unwrap()
}

/// The words of each match of `query` in a message that is not loaded.
fn words(blocks: &[&str], query: &str) -> Vec<String> {
    let messages = [message("old", blocks), message("loaded", &["hello"])];
    let options = SearchOptions {
        floor: Some("message:0:top:loaded"),
        ..SearchOptions::default()
    };
    let found = search_with(&messages, query, &options).matches;
    found.into_iter().filter_map(|m| m.snippet).collect()
}

#[test]
fn a_match_that_is_not_loaded_brings_the_sentence_around_it() {
    let long = "alpha ".repeat(40);
    let after_long = format!("{long}needle {long}");
    let unbroken = "x".repeat(200);
    let after_unbroken = format!("{unbroken}needle{unbroken}");
    for (case, blocks, expected) in [
        (
            "its sentence and the next",
            vec![
                "Hello. The needle is here! It is sharp. More follows after that, and it goes on for longer than one line of the list can show anyone.",
            ],
            "The needle is here! It is sharp.".to_string(),
        ),
        (
            "blocks and lines",
            vec!["First block", "the needle", "last\n\nline"],
            "the needle last line".to_string(),
        ),
        (
            "a long sentence is cut between words",
            vec![&after_long],
            format!("…{}needle{}…", "alpha ".repeat(6), " alpha".repeat(18)),
        ),
        (
            "a text without spaces is cut anywhere",
            vec![&after_unbroken],
            format!("…{}needle{}…", "x".repeat(40), "x".repeat(114)),
        ),
        (
            "letters that grow in lowercase",
            vec!["İİİİ. Ünder the NEEDLE"],
            "Ünder the NEEDLE".to_string(),
        ),
        (
            "a message from an agent",
            vec![
                "<mainframe-agent-message from=\"a\" kind=\"send\">\nA needle\n</mainframe-agent-message>",
            ],
            "A needle".to_string(),
        ),
    ] {
        assert_eq!(words(&blocks, "needle"), [expected], "{case}");
    }
}

/// The list names a message the client has not loaded, so the match must say
/// whose it is and when it was written, and never make a time up.
#[test]
fn a_match_says_who_wrote_it_and_when() {
    let told =
        "<mainframe-agent-message from=\"a\" kind=\"send\">\nA needle\n</mainframe-agent-message>";
    let asked = message("ask", &["A needle?"]);
    let mut replied = message("reply", &["The needle."]);
    replied.r#type = DisplayMessageType::Assistant;
    replied.timestamp = "2026-07-04T09:12:00.000Z".into();
    let mut undated = message("undated", &["Another needle"]);
    undated.metadata = Some([(TIME_UNKNOWN_KEY.into(), true.into())].into());
    let messages = [asked, replied, message("told", &[told]), undated];

    let found = search(&messages, "needle").matches;
    let said: Vec<_> = found
        .iter()
        .map(|m| (m.container_id.as_str(), m.role, m.timestamp.as_deref()))
        .collect();
    assert_eq!(
        said,
        [
            ("ask", HistoryMatchRole::User, Some("now")),
            (
                "reply",
                HistoryMatchRole::Assistant,
                Some("2026-07-04T09:12:00.000Z")
            ),
            ("told", HistoryMatchRole::Assistant, Some("now")),
            ("undated", HistoryMatchRole::User, None),
        ]
    );
}

#[test]
fn words_never_match_across_blocks() {
    assert!(words(&["nee", "dle"], "needle").is_empty());
}

/// A list row marks the match it stands for, which can be any in its words.
#[test]
fn a_match_says_where_in_its_words_it_is() {
    let long = "alpha ".repeat(12);
    let cut = format!("{long}needle, needle");
    for (text, query, expected) in [
        (
            "A needle\n\nor a  needle.",
            "needle",
            vec!["needle\n", "needle."],
        ),
        ("İ🙂 needle needle", "NEEDLE", vec!["needle ", "needle"]),
        (&cut, "needle", vec!["needle,", "needle"]),
        ("a b a b", " b", vec![" b a", " b"]),
    ] {
        let messages = [message("old", &[text]), message("loaded", &["hello"])];
        let options = SearchOptions {
            floor: Some("message:0:top:loaded"),
            ..SearchOptions::default()
        };
        let found = search_with(&messages, query, &options).matches;
        assert_eq!(found.len(), expected.len(), "{text}");
        for (found, expected) in found.iter().zip(expected) {
            let units: Vec<u16> = found.snippet.as_ref().unwrap().encode_utf16().collect();
            let rest = String::from_utf16(&units[found.snippet_at.unwrap()..]).unwrap();
            let expected = expected.replace('\n', " ");
            assert!(rest.starts_with(&expected), "{text}: {rest}");
        }
    }
}

#[test]
fn no_words_are_cut_that_the_result_leaves_out() {
    let row: String = (0..600).map(|i| format!("Row {i} here. ")).collect();
    let messages: Vec<_> = (0..5)
        .map(|i| message(&format!("m{i}"), &[&row, &row]))
        .chain([message("loaded", &["here"])])
        .collect();
    let options = SearchOptions {
        floor: Some("message:0:top:loaded"),
        ..SearchOptions::default()
    };
    let before = snippet::BUILT.get();
    let result = search_with(&messages, "here", &options);
    assert_eq!((result.total, result.matches.len()), (6001, MAX_MATCHES));
    let shown = result.matches.iter().filter(|m| m.snippet.is_some());
    assert_eq!(shown.count(), 500);
    assert_eq!(snippet::BUILT.get() - before, 500);
}

#[test]
fn only_the_newest_matches_bring_their_words() {
    let messages: Vec<_> = (0..700)
        .map(|i| message(&format!("m{i}"), &["a"]))
        .collect();
    let options = SearchOptions {
        floor: Some("message:0:top:m600"),
        ..SearchOptions::default()
    };
    let result = search_with(&messages, "a", &options);
    let with_words: Vec<_> = result
        .matches
        .iter()
        .enumerate()
        .filter_map(|(i, found)| found.snippet.is_some().then_some(i))
        .collect();
    assert_eq!(result.total, 700);
    assert_eq!(with_words, (100..600).collect::<Vec<_>>());
}

#[test]
fn a_long_message_brings_the_words_of_its_newest_matches() {
    let text: String = (0..2500).map(|i| format!("Row {i} here. ")).collect();
    let messages = [message("old", &[&text]), message("loaded", &["here"])];
    let options = SearchOptions {
        floor: Some("message:0:top:loaded"),
        ..SearchOptions::default()
    };
    let result = search_with(&messages, "here", &options);
    assert_eq!((result.total, result.matches.len()), (2501, MAX_MATCHES));
    let words: Vec<_> = result
        .matches
        .iter()
        .filter_map(|found| Some((found.occurrence, found.snippet.as_deref()?)))
        .collect();
    assert_eq!(words.len(), 500);
    assert_eq!(words[0], (2000, "Row 2000 here. Row 2001 here."));
    assert_eq!(words[499], (2499, "Row 2499 here."));
}
