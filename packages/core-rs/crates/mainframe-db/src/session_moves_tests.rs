use super::{SourceMove, arrive, commit, get};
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

#[test]
fn active_share_survives_reopen_and_blocks_moves_until_access_ends() {
    use crate::branch_sources::{self, Source};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("live.db");
    let db = open(&path);
    add_chat(&db);
    let binding = Source {
        chat_id: "c".into(),
        source_id: "branch_a".into(),
        title: "Launch".into(),
        endpoint: "https://cloud.example".into(),
        ticket: "test credential".into(),
        prefix: "reviewed".into(),
        count: 2,
    };
    branch_sources::register(db.connection(), &binding).unwrap();
    drop(db);
    let db = open(&path);
    let conn = db.connection();
    let saved = branch_sources::list(conn).unwrap();
    assert_eq!(saved.len(), 1);
    assert_eq!(saved[0].chat_id, "c");
    branch_sources::remove(conn, "branch_a", "expired").unwrap();
    assert!(matches!(
        commit(conn, "c", &record("m1")),
        Err(DbError::Invalid(_))
    ));
    branch_sources::remove(conn, "branch_a", &binding.ticket).unwrap();
    commit(conn, "c", &record("m1")).unwrap();
    assert!(branch_sources::register(conn, &binding).is_err());
}

#[test]
fn only_the_owners_own_finished_move_leads_to_another_chat() {
    let dir = tempfile::tempdir().unwrap();
    let db = open(&dir.path().join("mainframe.db"));
    add_chat(&db);
    let conn = db.connection();
    let reached = |receipt, chat| arrive(conn, "c", receipt, chat).unwrap();
    let listed = || {
        let chats = db.chats.recent(10, true, &[]).unwrap();
        chats.into_iter().map(|chat| chat.id).collect::<Vec<_>>()
    };
    assert!(!reached(("m1", "abc123"), "new"), "it hasn't moved");
    commit(conn, "c", &record("m1")).unwrap();
    assert!(!reached(("m2", "abc123"), "new"), "another move");
    assert_eq!(listed(), ["c"], "nobody has seen the new chat yet");
    for _ in 0..2 {
        assert!(reached(("m1", "abc123"), "new"));
    }
    assert!(!reached(("m1", "abc123"), "other"), "it became one chat");
    conn.execute("UPDATE chats SET pinned=1", []).unwrap();
    assert!(listed().is_empty());

    conn.execute("DELETE FROM session_moves", []).unwrap();
    let mut handed = record("m3");
    handed.worker_id = "member:james".into();
    commit(conn, "c", &handed).unwrap();
    assert!(!reached(("m3", "abc123"), "new"), "a person has it");
    assert_eq!(listed(), ["c"]);
}
