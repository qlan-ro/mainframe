use super::*;

fn started(call: &str) -> HtmlStreamEvent {
    HtmlStreamEvent::Started {
        tool_call_id: call.into(),
        path: Some("/w/page.html".into()),
    }
}

#[test]
fn a_document_grows_for_its_followers_until_its_own_session_drops_it() {
    let live = LiveHtml::default();
    assert!(live.apply("chat", "s1", started("call")));
    let mut follower = live.follow("chat", "call").unwrap();
    assert!(!live.apply("chat", "s1", HtmlStreamEvent::Appended("<p>".into())));
    assert!(!live.apply("chat", "s1", HtmlStreamEvent::Appended("hi".into())));
    assert_eq!(follower.borrow_and_update().html, "<p>hi");
    live.apply("chat", "s1", HtmlStreamEvent::Finished);
    assert!(follower.borrow_and_update().finished);

    assert!(live.follow("chat", "other").is_none());
    assert!(live.follow("other", "call").is_none());
    assert!(!live.clear("chat", "superseded", None));
    assert!(!live.clear("chat", "s1", Some("other")));
    assert!(live.clear("chat", "s1", Some("call")));
    assert!(live.current("chat").is_none());
    assert!(follower.has_changed().is_err());
}

#[test]
fn a_document_stops_growing_at_the_limit() {
    let live = LiveHtml::default();
    live.apply("chat", "s1", started("call"));
    let follower = live.follow("chat", "call").unwrap();
    live.apply("chat", "s1", HtmlStreamEvent::Appended("<p>".into()));
    live.apply(
        "chat",
        "s1",
        HtmlStreamEvent::Appended("a".repeat(MAX_LIVE_BYTES)),
    );
    live.apply("chat", "s1", HtmlStreamEvent::Appended("later".into()));
    assert_eq!(follower.borrow().html, "<p>");
    assert!(follower.borrow().finished);
}
