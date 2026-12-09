#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use rusqlite::Connection;

use mainframe_db::migrations::LATEST_VERSION;
use mainframe_db::schema::initialize_schema;

const NOW: &str = "2026-01-01T00:00:00.000Z";

fn seed_project_and_chat(db: &Connection) {
    db.execute(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES (?, ?, ?, ?, ?)",
        rusqlite::params!["p1", "p", "/tmp/p", NOW, NOW],
    )
    .unwrap();
    db.execute(
        "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        rusqlite::params!["c1", "claude", "p1", "active", NOW, NOW],
    )
    .unwrap();
}

#[test]
fn rejects_deleting_a_tag_that_is_still_applied() {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
    initialize_schema(&db).unwrap();
    seed_project_and_chat(&db);
    db.execute(
        "INSERT INTO tags (name, color, created_at) VALUES (?, ?, ?)",
        rusqlite::params!["feature", "blue", NOW],
    )
    .unwrap();
    db.execute(
        "INSERT INTO chat_tags (chat_id, tag, source, created_at) VALUES (?, ?, 'user', ?)",
        rusqlite::params!["c1", "feature", NOW],
    )
    .unwrap();

    let err = db
        .execute("DELETE FROM tags WHERE name = ?", ["feature"])
        .unwrap_err();
    assert!(err.to_string().to_lowercase().contains("foreign key"));
}

#[test]
fn a_schema_from_a_newer_release_opens_unchanged() {
    let db = Connection::open_in_memory().unwrap();
    initialize_schema(&db).unwrap();
    db.pragma_update(None, "user_version", LATEST_VERSION + 1)
        .unwrap();

    initialize_schema(&db).unwrap();

    let version: i64 = db
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap();
    assert_eq!(version, LATEST_VERSION + 1);
}
