use super::*;
use crate::DatabaseManager;

fn asks(name: Option<&str>) -> NewMoveRequest {
    NewMoveRequest {
        target: name.map(|name| MoveTarget {
            kind: MoveTargetKind::Member,
            name: name.into(),
        }),
        reason: "The laptop is closing.".into(),
        next_step: Some("Run the tests.".into()),
    }
}

#[test]
fn a_chat_has_one_waiting_request_and_a_decided_one_stays_decided() {
    let dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::open(&dir.path().join("mainframe.db")).unwrap();
    let project = db.projects.create("/tmp/moves", None).unwrap().id;
    let conn = db.connection();
    for chat in ["c1", "c2"] {
        conn.execute(
            "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at)
             VALUES (?, 'claude', ?, 'active', 'now', 'now')",
            [chat, project.as_str()],
        )
        .unwrap();
    }

    let first = propose(conn, "c1", &asks(Some("Olivia"))).unwrap();
    assert_eq!(first.target, asks(Some("Olivia")).target);
    assert_eq!(first.next_step.as_deref(), Some("Run the tests."));
    assert_eq!(propose(conn, "c1", &asks(None)).unwrap(), first);
    let other = propose(conn, "c2", &asks(None)).unwrap();
    assert_eq!(
        (other.target, other.status),
        (None, MoveRequestStatus::Pending)
    );

    assert!(decide(conn, "c1", &first.id, MoveRequestStatus::Pending).is_err());
    assert!(!decide(conn, "c2", &first.id, MoveRequestStatus::Accepted).unwrap());
    assert!(decide(conn, "c1", &first.id, MoveRequestStatus::Withdrawn).unwrap());
    assert!(!decide(conn, "c1", &first.id, MoveRequestStatus::Accepted).unwrap());
    let settled = find(conn, "c1", &first.id).unwrap().unwrap();
    assert_eq!(settled.status, MoveRequestStatus::Withdrawn);
    assert!(settled.decided_at.is_some());
    assert_ne!(propose(conn, "c1", &asks(None)).unwrap().id, first.id);
}
