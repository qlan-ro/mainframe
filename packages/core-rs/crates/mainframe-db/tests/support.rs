#![allow(clippy::unwrap_used, clippy::expect_used, reason = "Test fixtures")]

use mainframe_db::DatabaseManager;
use mainframe_types::chat::{Chat, NewChat};
use mainframe_types::chat_patch::ChatPatch;

/// An in-memory database with one regular project, whose id is returned.
pub fn memory_db() -> (DatabaseManager, String) {
    let db = DatabaseManager::open(std::path::Path::new(":memory:")).unwrap();
    let project_id = db.projects.create("/project", None).unwrap().id;
    (db, project_id)
}

/// An on-disk database (reopenable at `t.db` in the returned dir) with one project.
pub fn open() -> (tempfile::TempDir, DatabaseManager, String) {
    let dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::open(&dir.path().join("t.db")).unwrap();
    let project_id = db.projects.create("/project", None).unwrap().id;
    (dir, db, project_id)
}

pub fn new_chat(project_id: &str) -> NewChat {
    NewChat {
        project_id: project_id.to_string(),
        adapter_id: "claude".to_string(),
        ..Default::default()
    }
}

pub fn chat_on(db: &DatabaseManager, project_id: &str, adapter: &str) -> Chat {
    db.chats
        .create(&NewChat {
            adapter_id: adapter.to_string(),
            ..new_chat(project_id)
        })
        .unwrap()
}

pub fn set_session(db: &DatabaseManager, chat_id: &str, session: &str) {
    let patch = ChatPatch {
        vendor_session_id: Some(session.to_string()),
        ..Default::default()
    };
    db.chats.update(chat_id, &patch).unwrap();
}

pub fn ids(chats: Vec<Chat>) -> Vec<String> {
    chats.into_iter().map(|chat| chat.id).collect()
}
