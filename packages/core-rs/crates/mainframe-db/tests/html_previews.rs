//! `HtmlPreviewsRepository` (migration 39).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_db::DatabaseManager;
use mainframe_db::html_previews::PublishOutcome;
use mainframe_types::html_preview::HtmlPreview;

use crate::support::{memory_db, new_chat};

fn chat_id(db: &DatabaseManager, project_id: &str) -> String {
    db.chats.create(&new_chat(project_id)).unwrap().id
}

/// A preview the call `call_<id>` published.
fn preview(id: &str, chat_id: &str, html: &str) -> HtmlPreview {
    HtmlPreview {
        id: id.into(),
        chat_id: chat_id.into(),
        tool_call_id: format!("call_{id}"),
        title: Some("Chart".into()),
        html: html.into(),
        bytes: html.len(),
        created_at: "2026-12-01T00:00:00.000Z".into(),
    }
}

#[test]
fn reads_only_through_the_publishing_call_and_a_call_publishes_once() {
    let (db, p) = memory_db();
    let chat = chat_id(&db, &p);
    let first = preview("hp_a", &chat, "<p>x</p>");
    db.html_previews.publish(&first, 1024).unwrap();
    // The same reference on another call's row resolves to nothing.
    assert!(
        db.html_previews
            .get(&chat, "call_other", "hp_a")
            .unwrap()
            .is_none()
    );
    // The call that published cannot publish a different document as well.
    let second = HtmlPreview {
        id: "hp_b".into(),
        ..first
    };
    assert_eq!(
        db.html_previews.publish(&second, 1024).unwrap(),
        PublishOutcome::CallTaken
    );
    assert!(
        db.html_previews
            .get(&chat, "call_hp_a", "hp_b")
            .unwrap()
            .is_none()
    );
}

#[test]
fn refuses_a_preview_past_the_chat_budget() {
    let (db, p) = memory_db();
    let chat = chat_id(&db, &p);
    db.html_previews
        .publish(&preview("hp_a", &chat, "0123456789"), 16)
        .unwrap();
    assert_eq!(
        db.html_previews
            .publish(&preview("hp_b", &chat, "0123456789"), 16)
            .unwrap(),
        PublishOutcome::OverBudget { used: 10 }
    );
    assert!(
        db.html_previews
            .get(&chat, "call_hp_b", "hp_b")
            .unwrap()
            .is_none()
    );
    // Another chat has a budget of its own.
    let other = chat_id(&db, &p);
    assert!(matches!(
        db.html_previews
            .publish(&preview("hp_c", &other, "0123456789"), 16)
            .unwrap(),
        PublishOutcome::Stored(_)
    ));
}
