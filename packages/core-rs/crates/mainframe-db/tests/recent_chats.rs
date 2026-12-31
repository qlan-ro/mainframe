//! `ChatsRepository::recent`, the session list's page.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support::{memory_db, new_chat};

#[test]
fn a_started_chat_is_listed_as_any_other_whatever_its_report() {
    for status in ["running", "completed"] {
        let (db, project) = memory_db();
        let chat = || db.chats.create(&new_chat(&project)).unwrap().id;
        let (started, starter) = (chat(), chat());
        db.connection()
            .execute(
                "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, role, status, \
                 depth, created_at, updated_at) VALUES ('r', ?, ?, 'session', ?, 0, 't', 't')",
                [&starter, &started, status],
            )
            .unwrap();
        let listed = |limit| {
            let chats = db.chats.recent(limit, true, &[]).unwrap();
            chats.into_iter().map(|chat| chat.id).collect::<Vec<_>>()
        };
        assert_eq!(listed(10), [starter.clone(), started], "{status}");
        assert_eq!(listed(1), [starter], "{status}: past the limit");
    }
}
