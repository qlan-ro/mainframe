#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use rusqlite::Connection;

use mainframe_db::DbError;
use mainframe_db::migrate::{Migration, run_versioned};
use mainframe_db::migrations::{LATEST_VERSION, migrations, run_migrations};
use mainframe_db::schema::initialize_schema;

const NOW: &str = "2026-01-01T00:00:00.000Z";

fn user_version(db: &Connection) -> i64 {
    db.pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap()
}

fn strings(db: &Connection, sql: &str) -> Vec<String> {
    let mut stmt = db.prepare(sql).unwrap();
    stmt.query_map([], |row| row.get::<_, String>(0))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

// Every CREATE statement, in a stable order — the on-disk schema identity.
fn schema_sql(db: &Connection) -> String {
    strings(
        db,
        "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name",
    )
    .join("\n")
}

fn seed_project(db: &Connection) {
    db.execute(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES ('p1', 'proj', '/tmp/p1', ?, ?)",
        [NOW, NOW],
    )
    .unwrap();
}

#[test]
fn migration_versions_are_contiguous_from_1() {
    let versions: Vec<i64> = migrations().iter().map(|m| m.version).collect();
    let expected: Vec<i64> = (1..=*versions.last().unwrap()).collect();
    assert_eq!(versions, expected);
}

#[test]
fn re_initializing_is_idempotent_stamps_unversioned_dbs_and_never_downgrades() {
    let db = Connection::open_in_memory().unwrap();
    initialize_schema(&db).unwrap();
    let sql_before = schema_sql(&db);
    let scratch: (String, String) = db
        .query_row(
            "SELECT name, path FROM projects WHERE id = 'mainframe-no-project'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(
        scratch,
        ("No project".into(), "mainframe:no-project".into())
    );

    initialize_schema(&db).unwrap();
    assert_eq!(
        (user_version(&db), schema_sql(&db)),
        (LATEST_VERSION, sql_before.clone()),
        "re-run"
    );

    // The old ad-hoc code fully migrated but never stamped a version.
    db.pragma_update(None, "user_version", 0_i64).unwrap();
    initialize_schema(&db).unwrap();
    assert_eq!(
        (user_version(&db), schema_sql(&db)),
        (LATEST_VERSION, sql_before),
        "legacy"
    );

    db.pragma_update(None, "user_version", LATEST_VERSION + 1)
        .unwrap();
    initialize_schema(&db).unwrap();
    assert_eq!(user_version(&db), LATEST_VERSION + 1, "newer release");
}

#[test]
fn an_unstamped_v18_db_gets_every_backfill_and_the_fresh_schema() {
    let db = Connection::open_in_memory().unwrap();
    // Before migration 19 (plan_mode), so permission_mode='plan' survives to be backfilled.
    run_migrations(&db, 18).unwrap();
    seed_project(&db);
    db.execute_batch(&format!(
        "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at, permission_mode) VALUES
           ('c1', 'claude-sdk', 'p1', 'active', '{NOW}', '{NOW}', 'plan'),
           ('c2', 'codex', 'p1', 'active', '{NOW}', '{NOW}', 'default');
         INSERT INTO settings (id, category, key, value, updated_at)
           VALUES ('s1', 'provider', 'claude.defaultMode', 'plan', '{NOW}');"
    ))
    .unwrap();
    db.pragma_update(None, "user_version", 0_i64).unwrap();

    initialize_schema(&db).unwrap();

    let fresh = Connection::open_in_memory().unwrap();
    initialize_schema(&fresh).unwrap();
    assert_eq!(schema_sql(&db), schema_sql(&fresh));
    assert_eq!(user_version(&db), LATEST_VERSION);
    let chats = strings(
        &db,
        "SELECT id || ' ' || adapter_id || ' ' || permission_mode || ' ' || plan_mode FROM chats ORDER BY id",
    );
    assert_eq!(chats, vec!["c1 claude default 1", "c2 codex default 0"]);
    let settings = strings(
        &db,
        "SELECT key || '=' || value FROM settings WHERE category = 'provider' ORDER BY key",
    );
    assert_eq!(
        settings,
        vec!["claude.defaultMode=default", "claude.defaultPlanMode=true"]
    );
}

#[test]
fn a_v27_chat_row_survives_the_upgrade_with_new_columns_unset() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 27).unwrap();
    seed_project(&db);
    db.execute(
        "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at, worktree_path, branch_name)
         VALUES ('c1', 'claude', 'p1', 'active', ?, ?, '/wt/x', 'feature/x')",
        [NOW, NOW],
    )
    .unwrap();

    run_migrations(&db, LATEST_VERSION).unwrap();
    run_migrations(&db, LATEST_VERSION).unwrap();

    let row = strings(
        &db,
        "SELECT project_id || ' ' || temporary || ' ' || worktree_path || ' ' || branch_name || ' ' ||
           (parent_chat_id IS NULL) || (pending_fork IS NULL) || (created_by_chat_id IS NULL) || (base_branch IS NULL)
         FROM chats",
    );
    assert_eq!(row, vec!["p1 0 /wt/x feature/x 1111"]);
    let objects = strings(
        &db,
        "SELECT name FROM sqlite_master WHERE name IN ('idx_chats_parent_chat_id', 'delegated_tasks') ORDER BY name",
    );
    assert_eq!(objects, vec!["delegated_tasks", "idx_chats_parent_chat_id"]);
}

// 51 is the schema main shipped before projects, bots and teams.
#[test]
fn a_v51_database_upgrades_with_its_data_and_matches_a_fresh_one() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    {
        let db = Connection::open(&path).unwrap();
        db.execute_batch("PRAGMA foreign_keys = ON").unwrap();
        run_migrations(&db, 51).unwrap();
        seed_project(&db);
        db.execute_batch(&format!(
            "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at, title, claude_session_id)
               VALUES ('c1', 'claude', 'p1', 'active', '{NOW}', '{NOW}', 'Launch', 'native');
             INSERT INTO devices (device_id, device_name, created_at, push_token)
               VALUES ('phone', 'Phone', '{NOW}', 'ExponentPushToken[a]');
             INSERT INTO todos (id, number, project_id, title, created_at, updated_at)
               VALUES ('t1', 7, 'p1', 'Ship it', '{NOW}', '{NOW}');"
        ))
        .unwrap();
    }

    let db = mainframe_db::DatabaseManager::open(&path).unwrap();
    let conn = db.connection();
    assert_eq!(user_version(conn), LATEST_VERSION);
    let kept = strings(
        conn,
        "SELECT p.id || ' ' || p.path || ' ' || p.kind || ' ' || c.id || ' ' || c.title || ' ' ||
           c.claude_session_id || ' ' || t.number || ' ' || t.title
         FROM projects p JOIN chats c ON c.project_id = p.id JOIN todos t ON t.project_id = p.id",
    );
    assert_eq!(kept, ["p1 /tmp/p1 path c1 Launch native 7 Ship it"]);
    assert_eq!(
        db.devices.push_tokens().unwrap(),
        [("phone".to_owned(), "ExponentPushToken[a]".to_owned())]
    );
    assert!(strings(conn, "SELECT path FROM project_folders").is_empty());
    assert!(strings(conn, "SELECT \"table\" FROM pragma_foreign_key_check").is_empty());
    assert_eq!(strings(conn, "PRAGMA integrity_check"), ["ok"]);
    let fresh = Connection::open_in_memory().unwrap();
    initialize_schema(&fresh).unwrap();
    assert_eq!(schema_sql(conn), schema_sql(&fresh));

    let directory = db.project_bots.directory("p1").unwrap();
    let names: Vec<_> = directory
        .bots
        .iter()
        .map(|b| (b.name.as_str(), b.coordinator))
        .collect();
    assert_eq!(names, vec![("Atlas", true)]);
}

#[test]
fn failed_step_rolls_back_ddl_data_and_version_but_keeps_prior_steps() {
    let db = Connection::open_in_memory().unwrap();
    let migrations = [
        Migration {
            version: 1,
            up: |db| {
                db.execute_batch("CREATE TABLE kept(value INTEGER); INSERT INTO kept VALUES(7)")?;
                Ok(())
            },
        },
        Migration {
            version: 2,
            up: |db| {
                db.execute_batch("CREATE TABLE discarded(value INTEGER); UPDATE kept SET value=9")?;
                Err(DbError::Invariant("migration failed".into()))
            },
        },
    ];
    let err = run_versioned(&db, &migrations, 2).unwrap_err();
    assert_eq!(err.to_string(), "migration failed");
    let kept: i64 = db
        .query_row("SELECT value FROM kept", [], |r| r.get(0))
        .unwrap();
    assert_eq!((kept, user_version(&db)), (7, 1));
    assert!(db.prepare("SELECT * FROM discarded").is_err());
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
fn upgraded_tasks_keep_their_meaning_and_every_row_gains_empty_columns() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 90).unwrap();
    seed_project(&db);
    let todo = |id: &str, number: u8, status: &str, kind: &str| {
        db.execute(
            "INSERT INTO todos (id, number, project_id, title, status, type, created_at, updated_at)
             VALUES (?1, ?2, 'p1', 'T', ?3, ?4, 'c', 'c')",
            rusqlite::params![id, number, status, kind],
        )
        .unwrap();
    };
    todo("t1", 1, "done", "wont_fix");
    todo("t2", 2, "done", "bug");
    todo("t3", 3, "open", "invalid");
    db.execute(
        "INSERT INTO chats (id, adapter_id, project_id, created_at, updated_at) VALUES ('c1', 'claude', 'p1', ?1, ?1)",
        [NOW],
    )
    .unwrap();

    run_migrations(&db, LATEST_VERSION).unwrap();
    todo("t4", 4, "done", "duplicate");

    let read =
        "SELECT json_array(id, status, type, resolution, request_id) FROM todos ORDER BY number";
    assert_eq!(
        strings(&db, read),
        [
            r#"["t1","done","feature","wont_fix",null]"#,
            r#"["t2","done","bug",null,null]"#,
            r#"["t3","open","invalid",null,null]"#,
            r#"["t4","done","feature","duplicate",null]"#,
        ]
    );
    let chat = "SELECT json_array(id, task_key, request_id) FROM chats";
    assert_eq!(strings(&db, chat), [r#"["c1",null,null]"#]);
}

#[path = "migrations_settings.rs"]
mod settings;
