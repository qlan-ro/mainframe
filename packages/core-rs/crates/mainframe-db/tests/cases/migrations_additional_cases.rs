use super::*;

#[test]
fn produces_byte_identical_final_schema_fresh_vs_migrated() {
    let fresh = Connection::open_in_memory().unwrap();
    initialize_schema(&fresh).unwrap();

    let migrated = build_legacy_intermediate();
    initialize_schema(&migrated).unwrap();

    assert_eq!(schema_sql(&migrated), schema_sql(&fresh));
    assert_eq!(user_version(&migrated), user_version(&fresh));
}

#[test]
fn migration_36_leaves_existing_worktree_base_unknown() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 35).unwrap();
    db.execute(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES ('p', 'Project', '/repo', 'now', 'now')",
        [],
    ).unwrap();
    db.execute(
        "INSERT INTO chats (id, adapter_id, project_id, created_at, updated_at, worktree_path, branch_name)
         VALUES ('c', 'claude', 'p', 'now', 'now', '/wt/x', 'feature/x')",
        [],
    ).unwrap();
    run_migrations(&db, 36).unwrap();
    let row: (String, String, Option<String>) = db
        .query_row(
            "SELECT worktree_path, branch_name, base_branch FROM chats WHERE id = 'c'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap();
    assert_eq!(row, ("/wt/x".to_string(), "feature/x".to_string(), None));
}

#[test]
fn migrations_38_and_39_upgrade_steering_then_html_previews() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 37).unwrap();
    assert!(
        db.prepare("SELECT steer_input_id FROM delegated_tasks")
            .is_err()
    );

    run_migrations(&db, 38).unwrap();
    db.prepare("SELECT steer_input_id FROM delegated_tasks")
        .unwrap();
    assert!(db.prepare("SELECT id FROM html_previews").is_err());

    run_migrations(&db, LATEST_VERSION).unwrap();
    assert_eq!(user_version(&db), LATEST_VERSION);
    db.prepare("SELECT steer_input_id FROM delegated_tasks")
        .unwrap();
    db.prepare("SELECT id FROM html_previews").unwrap();
}

#[test]
fn migration_30_adds_the_one_side_chat_per_parent_unique_index() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 29).unwrap();
    assert_eq!(user_version(&db), 29);

    run_migrations(&db, LATEST_VERSION).unwrap();
    assert_eq!(user_version(&db), LATEST_VERSION);

    let has_index: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_chats_one_side_chat'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(has_index, 1);
    // idempotent re-run doesn't fail.
    run_migrations(&db, LATEST_VERSION).unwrap();
}
