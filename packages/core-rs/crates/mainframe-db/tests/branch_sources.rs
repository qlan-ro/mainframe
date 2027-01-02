#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_db::DatabaseManager;
use mainframe_db::branch_sources::{self, Source};
use mainframe_db::migrations::run_migrations;
use rusqlite::Connection;

use crate::support::{new_chat, open};

fn source(chat_id: &str) -> Source {
    Source {
        chat_id: chat_id.into(),
        source_id: "branch_review".into(),
        title: "Launch".into(),
        endpoint: "https://cloud.example".into(),
        ticket: "issued".into(),
        prefix: "reviewed".into(),
        count: 2,
    }
}

fn ids(sources: Vec<Source>) -> Vec<String> {
    sources.into_iter().map(|s| s.source_id).collect()
}

#[test]
fn a_v65_share_upgrades_live_and_outlives_a_removed_project() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    {
        let db = Connection::open(&path).unwrap();
        db.execute_batch("PRAGMA foreign_keys = ON").unwrap();
        run_migrations(&db, 65).unwrap();
        db.execute_batch(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at)
             VALUES ('p1', 'proj', '/tmp/p1', 'now', 'now');
             INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at)
             VALUES ('c1', 'claude', 'p1', 'active', 'now', 'now');
             INSERT INTO branch_sources (source_id,chat_id,title,endpoint,ticket,prefix,row_count)
             VALUES ('branch_review','c1','Launch','https://cloud.example','issued','reviewed',2);",
        )
        .unwrap();
    }
    let db = DatabaseManager::open(&path).unwrap();
    let conn = db.connection();
    assert_eq!(ids(branch_sources::list(conn).unwrap()), ["branch_review"]);
    db.projects.remove("p1").unwrap();
    let kept = branch_sources::list(conn).unwrap();
    assert_eq!(
        kept[0].ticket, "issued",
        "the ticket that can end the share"
    );
    assert!(branch_sources::active(conn, "c1").unwrap());
}

#[test]
fn an_ending_share_stays_until_cloud_confirms_and_cannot_be_reused() {
    let (dir, db, project) = open();
    let chat = db.chats.create(&new_chat(&project)).unwrap();
    let conn = db.connection();
    let binding = source(&chat.id);
    branch_sources::register(conn, &binding).unwrap();
    branch_sources::end(conn, "branch_review", "another ticket", None).unwrap();
    assert_eq!(ids(branch_sources::list(conn).unwrap()), ["branch_review"]);
    for (reason, kept) in [(Some("history_changed"), "first"), (None, "repeated")] {
        let stored = branch_sources::end(conn, "branch_review", "issued", reason).unwrap();
        assert_eq!(stored.as_deref(), Some("history_changed"), "{kept}");
    }
    assert!(branch_sources::register(conn, &binding).is_err());
    drop(db);
    let db = DatabaseManager::open(&dir.path().join("t.db")).unwrap();
    let conn = db.connection();
    assert!(branch_sources::list(conn).unwrap().is_empty());
    assert_eq!(
        ids(branch_sources::ending(conn).unwrap()),
        ["branch_review"]
    );
    assert!(branch_sources::active(conn, &chat.id).unwrap());
    branch_sources::remove(conn, "branch_review", "issued").unwrap();
    assert!(branch_sources::ending(conn).unwrap().is_empty());
    branch_sources::register(conn, &binding).unwrap();
}

#[test]
fn an_active_chat_cannot_register_a_second_source() {
    let (_dir, db, project) = open();
    let chat = db.chats.create(&new_chat(&project)).unwrap();
    let mut binding = source(&chat.id);
    let conn = db.connection();
    branch_sources::register(conn, &binding).unwrap();
    branch_sources::register(conn, &binding).unwrap();
    binding.source_id = "branch_second".into();
    assert!(branch_sources::register(conn, &binding).is_err());
    assert_eq!(ids(branch_sources::list(conn).unwrap()), ["branch_review"]);
}
