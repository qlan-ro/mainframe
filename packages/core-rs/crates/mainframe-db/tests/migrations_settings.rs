use super::*;

fn before_scopes() -> Connection {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 90).unwrap();
    seed_project(&db);
    db.execute_batch(
        "INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at)
            VALUES ('c','p1','claude','archived','2001-01-01','2001-01-01');
         INSERT INTO project_bots(id,project_id,name,created_at) VALUES ('b','p1','Finch','2001-01-01');
         INSERT INTO credentials(id,name,purpose,hosts,access,label,created_at,updated_at)
            VALUES ('key','Example','agent','[]','read','example','2001-01-01','2001-01-01');
         INSERT INTO credential_grants(id,credential_id,project_id,bot_id,access,duration,chat_id,created_at) VALUES
            ('1','key','p1',NULL,'read','chat','c','2001-01-01'),
            ('2','key',NULL,'b','read','always',NULL,'2001-01-01'),
            ('3','key',NULL,'b','read','once','c','2001-01-01');"
    ).unwrap();
    db
}

#[test]
fn existing_grants_keep_their_owners_and_lifetimes() {
    let db = before_scopes();
    run_migrations(&db, 91).unwrap();
    assert_eq!(
        strings(
            &db,
            "SELECT printf('%s/%s/%s/%s', project_id,bot_id,duration,chat_id)
                      FROM credential_grants WHERE target IS NULL ORDER BY id"
        ),
        ["p1//chat/c", "/b/always/", "/b/once/c"]
    );
    for sql in [
        "UPDATE credential_grants SET project_id=NULL WHERE id='1'",
        "UPDATE credential_grants SET bot_id='b' WHERE id='1'",
        "UPDATE credential_grants SET project_id='p1',bot_id=NULL WHERE id='2'",
        "UPDATE credential_grants SET chat_id=NULL WHERE id='3'",
    ] {
        assert!(db.execute(sql, []).is_err(), "{sql}");
    }
}

#[test]
fn old_archives_start_at_migration_without_changing_their_position() {
    let db = before_scopes();
    run_migrations(&db, 96).unwrap();
    assert_eq!(
        strings(
            &db,
            "SELECT updated_at FROM chats WHERE id='c'
        AND julianday(archived_at) BETWEEN julianday('now','-1 minute') AND julianday('now')"
        ),
        ["2001-01-01"]
    );
    db.execute("UPDATE chats SET status='active' WHERE id='c'", [])
        .unwrap();
    assert_eq!(
        strings(&db, "SELECT id FROM chats WHERE archived_at IS NULL"),
        ["c"]
    );
}
