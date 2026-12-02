//! What a delegated child's stream costs the daemon (#555), with the parent
//! attached and the child's row collapsed (no subscription: today's row) or
//! expanded (the row subscribes the child's session). Counts the session
//! updates the hub encodes and sends per chat; run with `--nocapture` for
//! the table the PR quotes.
use mainframe_display::{DisplayDelta, DisplaySnapshot, ProjectionStats};

use super::*;

fn message(chat: &str, id: &str, kind: DisplayMessageType, text: &str) -> DisplayMessage {
    DisplayMessage {
        id: id.to_string(),
        chat_id: chat.to_string(),
        r#type: kind,
        content: vec![DisplayContent::Leaf(LeafContent::Text {
            text: text.to_string(),
            parent_tool_use_id: None,
        })],
        timestamp: "2026-12-01T00:00:00.000Z".to_string(),
        metadata: None,
    }
}

/// A transcript of `steps` finished replies after a prompt, then the reply
/// that streams.
fn transcript(chat: &str, steps: usize, streamed: &str) -> Vec<DisplayMessage> {
    let mut messages = vec![message(chat, "p", DisplayMessageType::User, "Go")];
    messages.extend((0..steps).map(|i| {
        message(
            chat,
            &format!("s{i}"),
            DisplayMessageType::Assistant,
            "step",
        )
    }));
    messages.push(message(
        chat,
        "live",
        DisplayMessageType::Assistant,
        streamed,
    ));
    messages
}

fn delta(messages: Vec<DisplayMessage>, changed: Option<usize>) -> DisplayDelta {
    DisplayDelta {
        full: changed.is_none(),
        changes: changed
            .map(|ordinal| vec![(ordinal, messages[ordinal].clone())])
            .unwrap_or_default(),
        len: messages.len(),
        snapshot: DisplaySnapshot::new(messages),
        stats: ProjectionStats::default(),
    }
}

fn revise(hub: &FacadeHub, chat: &str, delta: DisplayDelta) {
    hub.on_chat_surface_event(ChatSurfaceEvent::DisplayRevision {
        chat_id: chat.to_string(),
        delta,
        streaming: None,
    });
}

/// Session updates sent per chat while the child streams `updates` text
/// growths after `steps` earlier steps.
fn child_stream(expanded: bool, steps: usize, updates: usize) -> (usize, usize) {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    hub.attach(&conn, "parent");
    if expanded {
        hub.attach(&conn, "child");
    }
    revise(
        &hub,
        "parent",
        delta(transcript("parent", 3, "Delegated."), None),
    );
    revise(&hub, "child", delta(transcript("child", steps, "W"), None));
    drain(&mut rx);
    let mut text = String::from("W");
    for _ in 0..updates {
        text.push_str("ork");
        let messages = transcript("child", steps, &text);
        let last = messages.len() - 1;
        revise(&hub, "child", delta(messages, Some(last)));
    }
    let frames = drain(&mut rx);
    let count = |chat: &str| {
        frames
            .iter()
            .filter(|frame| frame["params"]["sessionId"] == json!(chat))
            .count()
    };
    (count("parent"), count("child"))
}

#[tokio::test]
async fn a_streaming_child_costs_its_parent_nothing_and_an_expanded_row_one_update_each() {
    const UPDATES: usize = 50;
    eprintln!("| child steps | row | parent updates | child updates | per child update |");
    for steps in [10, 400] {
        for expanded in [false, true] {
            let (parent, child) = child_stream(expanded, steps, UPDATES);
            let row = if expanded { "expanded" } else { "collapsed" };
            eprintln!(
                "| {steps} | {row} | {parent} | {child} | {:.2} |",
                child as f64 / UPDATES as f64
            );
            assert_eq!(
                parent, 0,
                "the parent is not re-sent for its child's stream"
            );
            assert_eq!(child, if expanded { UPDATES } else { 0 });
        }
    }
}
