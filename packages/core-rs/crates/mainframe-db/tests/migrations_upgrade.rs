use super::*;

/// The newest schema before the December 2026 redesign.
const RELEASED: i64 = 88;
/// Tables that a later version adds to or rebuilds.
const TOUCHED: [&str; 6] = [
    "chats",
    "credential_grants",
    "devices",
    "github_pairs",
    "session_moves",
    "todos",
];

/// One query per table for every row, with the columns the table has now.
fn every_row(db: &Connection) -> Vec<String> {
    let tables = "SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name";
    let query = |table: String| {
        let columns = format!(
            "SELECT quote(name) || ', \"' || name || '\"' FROM pragma_table_info('{table}')"
        );
        let fields = strings(db, &columns).join(", ");
        format!("SELECT '{table} ' || json_object({fields}) FROM \"{table}\" ORDER BY 1")
    };
    strings(db, tables).into_iter().map(query).collect()
}

fn read(db: &Connection, queries: &[String]) -> Vec<String> {
    queries.iter().flat_map(|sql| strings(db, sql)).collect()
}

fn seed(db: &Connection) {
    seed_project(db);
    db.execute_batch(
        "INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at,title,claude_session_id) VALUES
            ('live','p1','claude','active','2001','2002','Launch','native'),
            ('old','p1','codex','archived','2001','2003','Done',NULL);
         INSERT INTO devices(device_id,device_name,created_at,push_token) VALUES ('phone','Phone','2001','token');
         INSERT INTO project_bots(id,project_id,name,created_at) VALUES ('b','p1','Finch','2001');
         INSERT INTO credentials(id,name,purpose,hosts,access,label,created_at,updated_at)
            VALUES ('key','Example','agent','[]','read','example','2001','2001');
         INSERT INTO credential_grants(id,credential_id,project_id,bot_id,access,duration,chat_id,created_at) VALUES
            ('1','key','p1',NULL,'read','chat','live','2001'),
            ('2','key',NULL,'b','read','always',NULL,'2001');
         INSERT INTO todos(id,number,project_id,title,status,type,created_at,updated_at) VALUES
            ('t1',1,'p1','Ship it','open','bug','2001','2001'),
            ('t2',2,'p1','Drop it','done','wont_fix','2001','2001');
         INSERT INTO github_pairs(todo_id,project_id,owner,repo,issue_number,issue_url,base_title,base_body,
            base_state,base_at,created_at) VALUES ('t1','p1','o','r',7,'u','Ship it','','open','2001','2001');
         INSERT INTO session_moves(chat_id,move_id,worker_id,project_id,fingerprint,committed_at)
            VALUES ('old','m','w','p1','f','2001');",
    )
    .unwrap();
}

#[test]
fn a_released_database_keeps_every_row_and_a_second_start_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    let (queries, before) = {
        let db = Connection::open(&path).unwrap();
        db.execute_batch("PRAGMA foreign_keys = ON").unwrap();
        run_migrations(&db, RELEASED).unwrap();
        seed(&db);
        let queries = every_row(&db);
        let rows = read(&db, &queries);
        for table in TOUCHED {
            assert!(rows.iter().any(|row| row.starts_with(table)), "{table}");
        }
        (queries, rows)
    };
    // Bots of every project became bots without one, which has a test of its own.
    // An older app must not find these approvals, so they changed tables.
    let moved: Vec<_> = queries
        .iter()
        .filter(|sql| !sql.contains("personal_bots"))
        .map(|sql| {
            sql.replace(
                "FROM \"credential_grants\"",
                "FROM \"credential_approvals\"",
            )
            .replace(", 'personal_id', \"personal_id\"", "")
        })
        .collect();
    let start = || {
        let db = mainframe_db::DatabaseManager::open(&path).unwrap();
        let conn = db.connection();
        assert_eq!(user_version(conn), LATEST_VERSION);
        assert!(strings(conn, "SELECT \"table\" FROM pragma_foreign_key_check").is_empty());
        let now = read(conn, &every_row(conn));
        (read(conn, &moved), now, schema_sql(conn))
    };

    let (kept, now, schema) = start();
    let reason_moved = |row: String| row.replace(r#""type":"wont_fix""#, r#""type":"feature""#);
    let without_copy = |row: String| row.replace(r#","personal_id":null"#, "");
    let expected: Vec<_> = before
        .into_iter()
        .map(reason_moved)
        .map(without_copy)
        .collect();
    assert_eq!(kept, expected);
    let (_, later, schema_later) = start();
    assert_eq!((later, schema_later), (now, schema));
}

#[test]
fn existing_named_sessions_keep_the_folder_available_at_upgrade() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 53).unwrap();
    seed_project(&db);
    db.execute_batch(&format!(
        "UPDATE projects SET kind = 'named' WHERE id = 'p1';
         INSERT INTO project_folders VALUES ('p1', 0, '/first');
         INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at, claude_session_id)
         VALUES ('draft', 'claude', 'p1', 'active', '{NOW}', '{NOW}', NULL),
                ('sent', 'claude', 'p1', 'archived', '{NOW}', '{NOW}', 'native');"
    ))
    .unwrap();
    run_migrations(&db, LATEST_VERSION).unwrap();
    db.execute("DELETE FROM project_folders", []).unwrap();
    let rows = strings(
        &db,
        "SELECT id || ' ' || COALESCE(bound_project_path, 'unset') FROM chats ORDER BY id",
    );
    assert_eq!(rows, vec!["draft unset", "sent /first"]);
}

#[test]
fn only_a_failure_is_unread_after_the_upgrade() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 110).unwrap();
    seed_project(&db);
    db.execute_batch(&format!(
        "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at, failed_at)
         VALUES ('done', 'claude', 'p1', 'active', '{NOW}', '{NOW}', NULL),
                ('failed', 'claude', 'p1', 'active', '{NOW}', '{NOW}', '{NOW}');"
    ))
    .unwrap();
    run_migrations(&db, LATEST_VERSION).unwrap();
    let unread = strings(&db, "SELECT id FROM chats WHERE unread_at IS NOT NULL");
    assert_eq!(unread, vec!["failed"]);
}

#[test]
fn project_request_ids_are_optional_and_unique_after_upgrading_from_122() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 122).unwrap();
    assert_eq!(user_version(&db), 122);
    seed_project(&db);
    db.execute_batch(
        "UPDATE projects SET kind = 'named' WHERE id = 'p1';
         INSERT INTO project_folders VALUES ('p1', 0, '/first');",
    )
    .unwrap();

    run_migrations(&db, 123).unwrap();
    assert_eq!(user_version(&db), 123);
    let links = "SELECT f.path FROM project_folders f JOIN projects p ON p.id = f.project_id
                 WHERE p.name = 'proj' AND p.kind = 'named' AND p.request_id IS NULL";
    assert_eq!(strings(&db, links), ["/first"]);
    let insert = "INSERT INTO projects (id, name, path, created_at, last_opened_at, request_id)
                  VALUES (?1, 'New', ?1, 'now', 'now', ?2)";
    db.execute(insert, [Some("p2"), None]).unwrap();
    db.execute(insert, ["p3", "create-1"]).unwrap();
    let duplicate = db.execute(insert, ["p4", "create-1"]).unwrap_err();
    assert_eq!(
        duplicate.sqlite_error_code(),
        Some(rusqlite::ErrorCode::ConstraintViolation)
    );
}
