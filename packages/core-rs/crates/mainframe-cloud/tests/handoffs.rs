use mainframe_cloud::{CloudStore, HandoffOffer, HandoffStatus, NewHandoffOffer};
use rusqlite::{Connection, params};
use serde_json::json;

fn offer(db: &Connection, id: &str, source: &str, recipient: &str) -> rusqlite::Result<usize> {
    db.execute(
        "INSERT INTO handoff_offers
         (id, project_id, owner_id, recipient_id, request_id, source_id, title, created_at)
         VALUES (?1, 'studio', 'owner', ?2, ?1, ?3, 'Fix sign-in', 't')",
        params![id, recipient, source],
    )
}

#[test]
fn a_version_nine_project_gains_one_open_offer_per_chat() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cloud.db");
    let db = Connection::open(&path).unwrap();
    for schema in [
        include_str!("../src/schema.sql"),
        "INSERT INTO users VALUES ('u1','s1','a@example.test','A','t'),('u2','s2','b@example.test','B','t');
         INSERT INTO projects VALUES ('studio','Studio','t');
         INSERT INTO memberships VALUES ('owner','studio','u1','owner','t',NULL),('member','studio','u2','member','t',NULL);
         PRAGMA user_version=9;",
    ] {
        db.execute_batch(schema).unwrap();
    }
    drop(CloudStore::open(&path).unwrap());

    db.pragma_update(None, "foreign_keys", true).unwrap();
    offer(&db, "first", "chat", "member").unwrap();
    assert!(offer(&db, "again", "chat", "member").is_err());
    assert!(offer(&db, "self", "other", "owner").is_err());
    db.execute(
        "UPDATE handoff_offers SET status = 'accepted' WHERE id = 'first'",
        [],
    )
    .unwrap();
    assert!(offer(&db, "again", "chat", "member").is_err());
    db.execute(
        "UPDATE handoff_offers SET status = 'declined' WHERE id = 'first'",
        [],
    )
    .unwrap();
    offer(&db, "again", "chat", "member").unwrap();
    db.execute("DELETE FROM projects", []).unwrap();
    let left: i64 = db
        .query_row("SELECT count(*) FROM handoff_offers", [], |row| row.get(0))
        .unwrap();
    assert_eq!(left, 0);
}

#[test]
fn offers_use_the_field_names_the_clients_read() {
    let offer = HandoffOffer {
        id: "offer".into(),
        project_id: "studio".into(),
        owner_id: "owner".into(),
        recipient_id: "member".into(),
        source_id: "source".into(),
        title: "Fix sign-in".into(),
        status: HandoffStatus::Pending,
        created_at: "t".into(),
        decided_at: None,
    };
    assert_eq!(
        serde_json::to_value(offer).unwrap(),
        json!({"id":"offer","projectId":"studio","ownerId":"owner","recipientId":"member",
               "sourceId":"source","title":"Fix sign-in","status":"pending",
               "createdAt":"t","decidedAt":null})
    );
    let body =
        json!({"requestId":"r","sourceId":"source","recipientId":"member","title":"Fix sign-in"});
    assert!(serde_json::from_value::<NewHandoffOffer>(body.clone()).is_ok());
    let mut spoofed = body;
    spoofed["ownerId"] = json!("someone");
    assert!(serde_json::from_value::<NewHandoffOffer>(spoofed).is_err());
}
