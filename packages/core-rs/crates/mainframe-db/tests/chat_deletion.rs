#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_db::{ChatListFilters, DatabaseManager};

use crate::support::{ids, new_chat, open, set_session};

#[test]
fn a_deleted_chat_survives_a_reopen_but_no_read_returns_it() {
    let (dir, db, project) = open();
    let kept = db.chats.create(&new_chat(&project)).unwrap();
    let deleted = db.chats.create(&new_chat(&project)).unwrap();
    set_session(&db, &deleted.id, "native-1");

    assert!(db.chats.mark_deleted(&deleted.id).unwrap());
    drop(db);
    let db = DatabaseManager::open(&dir.path().join("t.db")).unwrap();

    assert!(db.chats.get(&deleted.id).unwrap().is_none());
    let only_kept = [kept.id.as_str()];
    assert_eq!(ids(db.chats.list(&project).unwrap()), only_kept);
    assert_eq!(ids(db.chats.list_all().unwrap()), only_kept);
    let everything = ChatListFilters {
        include_archived: true,
        include_temporary: true,
        ..Default::default()
    };
    assert_eq!(ids(db.chats.list_filtered(&everything).unwrap()), only_kept);
    assert!(
        db.chats
            .find_by_external_session_id("native-1", &project)
            .unwrap()
            .is_none()
    );
    assert_eq!(
        db.chats.get_imported_session_ids(&project).unwrap(),
        ["native-1"],
        "a deleted chat's native session is not offered for import again"
    );
}

#[test]
fn deleting_again_or_deleting_an_unknown_chat_changes_nothing() {
    let (_dir, db, project) = open();
    let chat = db.chats.create(&new_chat(&project)).unwrap();

    assert!(db.chats.mark_deleted(&chat.id).unwrap());
    assert!(!db.chats.mark_deleted(&chat.id).unwrap());
    assert!(!db.chats.mark_deleted("missing").unwrap());
}
