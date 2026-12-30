use super::*;

#[test]
fn visible_text_drops_the_composers_markers_and_nothing_else() {
    let foo = "Referenced session @session[Foo]: /tmp/foo.jsonl";
    let bar = "Referenced session @session[Bar]: /tmp/bar.jsonl";
    let capture = "\0__MF_SANDBOX_CAPTURE__\n> **Preview captures**";
    let selector = "> - `element1` — selector `nav > .x`";
    let screenshot = "> - `screenshot1` — \"the gap\"";
    for (text, visible) in [
        (
            "<mainframe-agent-message from=\"abc\" kind=\"launch\">\nReview the diff\n</mainframe-agent-message>".to_string(),
            "Review the diff",
        ),
        (
            "<mainframe-agent-message unterminated".to_string(),
            "<mainframe-agent-message unterminated",
        ),
        (format!("{foo}\n{bar}\n\nlook at this"), "look at this"),
        (format!("{foo}\n{bar}"), ""),
        (format!("/review\n\n{foo}\n\nrest"), "/review\n\nrest"),
        (format!("/review @session[Foo]\n\n{foo}"), "/review @session[Foo]"),
        (
            format!("some prose\n{foo}\nmore prose"),
            "some prose\nReferenced session @session[Foo]: /tmp/foo.jsonl\nmore prose",
        ),
        ("inline @session[Foo]".to_string(), "inline @session[Foo]"),
        (
            format!("{capture}\n{selector}\n{screenshot}\n\nfix the spacing"),
            "fix the spacing",
        ),
        (format!("{capture}\n{selector}\n> like this?"), "> like this?"),
        (
            "> **Preview captures**\n> - `element1`".to_string(),
            "> **Preview captures**\n> - `element1`",
        ),
        (
            format!("{capture}\n{selector}\n\n{foo}\n\ncompare with @session[Foo]"),
            "compare with @session[Foo]",
        ),
    ] {
        assert_eq!(visible_message_text(&text), visible, "{text:?}");
        assert_eq!(visible_message_text(visible), visible, "again: {text:?}");
    }
}
