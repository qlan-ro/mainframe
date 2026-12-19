use super::{SourceMove, commit, get};
use crate::{DatabaseManager, DbError};

fn record(move_id: &str) -> SourceMove {
    SourceMove {
        move_id: move_id.into(),
        worker_id: "studio".into(),
        project_id: "remote-project".into(),
        fingerprint: "abc123".into(),
    }
}

fn open(path: &std::path::Path) -> DatabaseManager {
    DatabaseManager::open(path).unwrap()
}

fn add_chat(db: &DatabaseManager) {
    let project = db.projects.create("/tmp/move-project", None).unwrap();
    db.connection()
        .execute(
            "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at) \
             VALUES ('c', 'claude', ?1, 'active', 'now', 'now')",
            [project.id],
        )
        .unwrap();
}

#[test]
fn a_move_is_recorded_once_and_survives_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    let db = open(&path);
    add_chat(&db);
    assert_eq!(get(db.connection(), "c").unwrap(), None);
    commit(db.connection(), "c", &record("m1")).unwrap();
    commit(db.connection(), "c", &record("m1")).unwrap();
    drop(db);

    let db = open(&path);
    assert_eq!(get(db.connection(), "c").unwrap(), Some(record("m1")));
    commit(db.connection(), "c", &record("m1")).unwrap();
    let rows: i64 = db
        .connection()
        .query_row("SELECT COUNT(*) FROM session_moves", [], |r| r.get(0))
        .unwrap();
    assert_eq!(rows, 1);
}

#[test]
fn a_different_record_is_refused_and_the_first_stays() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(&dir.path().join("mainframe.db"));
    add_chat(&db);
    commit(db.connection(), "c", &record("m1")).unwrap();
    let mut other_fingerprint = record("m1");
    other_fingerprint.fingerprint = "def456".into();
    for (name, other) in [("move", record("m2")), ("fingerprint", other_fingerprint)] {
        let refused = commit(db.connection(), "c", &other);
        assert!(matches!(refused, Err(DbError::Invalid(_))), "{name}");
    }
    assert_eq!(get(db.connection(), "c").unwrap(), Some(record("m1")));
}

#[test]
fn an_unknown_chat_is_not_found() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(&dir.path().join("mainframe.db"));
    let missing = commit(db.connection(), "nope", &record("m1"));
    assert!(matches!(missing, Err(DbError::NotFound { .. })));
}
