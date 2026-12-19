#![allow(clippy::unwrap_used, reason = "Test fixtures and assertions")]

use mainframe_db::DatabaseManager;
use mainframe_db::artifact_drafts::{self, DraftFile};
use mainframe_db::migrations::run_migrations;
use rusqlite::Connection;

#[test]
fn upgrade_preserves_projects_and_reopening_restores_edited_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("worker.db");
    let legacy = Connection::open(&path).unwrap();
    run_migrations(&legacy, 50).unwrap();
    legacy
        .execute(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at)
        VALUES ('p', 'Demo', '/demo', '2026-01-01', '2026-01-01')",
            [],
        )
        .unwrap();
    drop(legacy);

    let db = DatabaseManager::open(&path).unwrap();
    assert!(artifact_drafts::list(&db, "p").unwrap().is_empty());
    let file = |content| DraftFile {
        path: "image".into(),
        content,
    };
    let draft =
        artifact_drafts::create(&db, "p", "Logo", "image", vec![file(vec![1])], None).unwrap();
    let id = draft.summary.id;
    artifact_drafts::edit(&db, "p", &id, 1, vec![file(vec![0, 255])]).unwrap();
    drop(db);

    let reopened = DatabaseManager::open(&path).unwrap();
    let saved = artifact_drafts::get(&reopened, "p", &id).unwrap();
    assert_eq!(saved.summary.revision, 2);
    assert_eq!(saved.files[0].content, [0, 255]);
    reopened.projects.remove("p").unwrap();
    assert!(artifact_drafts::get(&reopened, "p", &id).is_err());
}
