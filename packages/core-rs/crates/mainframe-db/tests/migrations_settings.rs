use super::*;
use mainframe_db::credential_grants as grants;
use mainframe_db::credentials;
use mainframe_types::credential::{CredentialAccess, GrantDuration, Grantee, GranteeKind};

fn before_scopes() -> Connection {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 88).unwrap();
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
                      FROM credential_approvals WHERE target IS NULL ORDER BY id"
        ),
        ["p1//chat/c", "/b/always/", "/b/once/c"]
    );
    for sql in [
        "UPDATE credential_approvals SET project_id=NULL WHERE id='1'",
        "UPDATE credential_approvals SET bot_id='b' WHERE id='1'",
        "UPDATE credential_approvals SET project_id='p1',bot_id=NULL WHERE id='2'",
        "UPDATE credential_approvals SET chat_id=NULL WHERE id='3'",
    ] {
        assert!(db.execute(sql, []).is_err(), "{sql}");
    }
}

/// What the last release without scoped approvals asks for the chat `c` or the bot `b`.
const RELEASED_READ: &str = "SELECT id FROM credential_grants WHERE credential_id = 'key'
    AND ((project_id = 'p1' AND ?1 IS NULL) OR bot_id = ?1)
    AND (chat_id IS NULL OR chat_id = 'c')";

fn released_reads(db: &Connection) -> usize {
    let mut found = 0;
    for bot in [None, Some("b")] {
        let mut read = db.prepare(RELEASED_READ).unwrap();
        found += read.query_map([bot], |_| Ok(())).unwrap().count();
    }
    found
}

fn approve(db: &Connection, kind: GranteeKind, duration: GrantDuration, target: Option<&str>) {
    let new = grants::NewGrant {
        credential_id: "key",
        grantee: &Grantee {
            kind,
            id: "p1".into(),
        },
        access: CredentialAccess::Read,
        duration,
        chat_id: (duration != GrantDuration::Always).then_some("c"),
    };
    grants::insert_for(db, &new, nanoid::nanoid!(), target).unwrap();
}

fn approvals(db: &Connection) -> usize {
    grants::list(db, "key").unwrap().len()
}

#[test]
fn a_released_app_never_finds_a_newer_approval() {
    let db = before_scopes();
    run_migrations(&db, LATEST_VERSION).unwrap();
    assert_eq!(released_reads(&db), 0, "after the upgrade");

    let target = Some("GET https://api.example.com/v1/items");
    approve(&db, GranteeKind::Project, GrantDuration::Once, target);
    approve(&db, GranteeKind::EverySession, GrantDuration::Always, None);
    db.execute(
        "UPDATE credential_approvals SET created_at = '2001-01-01' WHERE target IS NOT NULL",
        [],
    )
    .unwrap();
    assert_eq!(released_reads(&db), 0, "after new approvals");
}

#[test]
fn a_change_of_rules_or_key_ends_the_approvals_of_both_apps() {
    for change in [
        "UPDATE credentials SET hosts = '[\"other.example.com\"]'",
        "UPDATE credentials SET access = 'read_write'",
        "DELETE FROM credential_signing_key",
    ] {
        let db = before_scopes();
        run_migrations(&db, LATEST_VERSION).unwrap();
        credentials::register_signing_key(&db, "one").unwrap();
        db.execute(
            "INSERT INTO credential_grants
                (id,credential_id,project_id,access,duration,chat_id,created_at)
                VALUES ('old','key','p1','read','chat','c','2001-01-01')",
            [],
        )
        .unwrap();
        db.execute("UPDATE credentials SET name = 'Renamed'", [])
            .unwrap();
        assert_eq!((approvals(&db), released_reads(&db)), (2, 1));

        db.execute(change, []).unwrap();
        assert_eq!((approvals(&db), released_reads(&db)), (0, 0), "{change}");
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
