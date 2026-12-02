//! `HtmlPreviewsRepository` (migration 39).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::rc::Rc;

use rusqlite::Connection;

use mainframe_db::html_previews::PublishOutcome;
use mainframe_db::schema::initialize_schema;
use mainframe_db::{ChatsRepository, HtmlPreviewsRepository, ProjectsRepository};
use mainframe_types::chat::NewChat;
use mainframe_types::html_preview::HtmlPreview;

struct Repos {
    chats: ChatsRepository,
    previews: HtmlPreviewsRepository,
    project_id: String,
}

fn setup() -> Repos {
    let conn = Connection::open_in_memory().unwrap();
    conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
    initialize_schema(&conn).unwrap();
    let conn = Rc::new(conn);
    let project = ProjectsRepository::new(Rc::clone(&conn))
        .create("/tmp/html-previews", None)
        .unwrap();
    Repos {
        chats: ChatsRepository::new(Rc::clone(&conn)),
        previews: HtmlPreviewsRepository::new(conn),
        project_id: project.id,
    }
}

impl Repos {
    fn chat(&self) -> String {
        self.chats
            .create(&NewChat {
                project_id: self.project_id.clone(),
                adapter_id: "claude".into(),
                ..Default::default()
            })
            .unwrap()
            .id
    }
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
fn stores_once_and_returns_the_existing_row_on_retry() {
    let repos = setup();
    let chat = repos.chat();
    let first = preview("hp_a", &chat, "<p>one</p>");
    assert_eq!(
        repos.previews.publish(&first, 1024).unwrap(),
        PublishOutcome::Stored(first.clone())
    );
    let retry = HtmlPreview {
        created_at: "2026-12-02T00:00:00.000Z".into(),
        ..first.clone()
    };
    assert_eq!(
        repos.previews.publish(&retry, 1024).unwrap(),
        PublishOutcome::Existing(first.clone())
    );
    assert_eq!(
        repos.previews.get(&chat, "call_hp_a", "hp_a").unwrap(),
        Some(first)
    );
}

#[test]
fn reads_only_through_the_publishing_chat() {
    let repos = setup();
    let owner = repos.chat();
    let other = repos.chat();
    repos
        .previews
        .publish(&preview("hp_a", &owner, "<p>x</p>"), 1024)
        .unwrap();
    assert!(
        repos
            .previews
            .get(&other, "call_hp_a", "hp_a")
            .unwrap()
            .is_none()
    );
    assert!(
        repos
            .previews
            .get(&owner, "call_hp_a", "hp_missing")
            .unwrap()
            .is_none()
    );
}

#[test]
fn reads_only_through_the_publishing_call_and_a_call_publishes_once() {
    let repos = setup();
    let chat = repos.chat();
    let first = preview("hp_a", &chat, "<p>x</p>");
    repos.previews.publish(&first, 1024).unwrap();
    // The same reference on another call's row resolves to nothing.
    assert!(
        repos
            .previews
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
        repos.previews.publish(&second, 1024).unwrap(),
        PublishOutcome::CallTaken
    );
    assert!(
        repos
            .previews
            .get(&chat, "call_hp_a", "hp_b")
            .unwrap()
            .is_none()
    );
}

#[test]
fn refuses_a_preview_past_the_chat_budget() {
    let repos = setup();
    let chat = repos.chat();
    repos
        .previews
        .publish(&preview("hp_a", &chat, "0123456789"), 16)
        .unwrap();
    assert_eq!(
        repos
            .previews
            .publish(&preview("hp_b", &chat, "0123456789"), 16)
            .unwrap(),
        PublishOutcome::OverBudget { used: 10 }
    );
    assert!(
        repos
            .previews
            .get(&chat, "call_hp_b", "hp_b")
            .unwrap()
            .is_none()
    );
    // Another chat has a budget of its own.
    let other = repos.chat();
    assert!(matches!(
        repos
            .previews
            .publish(&preview("hp_c", &other, "0123456789"), 16)
            .unwrap(),
        PublishOutcome::Stored(_)
    ));
}

#[test]
fn deleting_the_chat_deletes_its_previews() {
    let repos = setup();
    let chat = repos.chat();
    repos
        .previews
        .publish(&preview("hp_a", &chat, "<p>x</p>"), 1024)
        .unwrap();
    repos.chats.delete(&chat).unwrap();
    assert!(
        repos
            .previews
            .get(&chat, "call_hp_a", "hp_a")
            .unwrap()
            .is_none()
    );
}
