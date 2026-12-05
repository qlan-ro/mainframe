use mainframe_db::migrations::{LATEST_VERSION, run_migrations};
use mainframe_db::turn_bookmarks::{self, Bookmark};
use rusqlite::Connection;

#[test]
fn bookmark_storage_upgrades_existing_chats_and_survives_reopen()
-> Result<(), Box<dyn std::error::Error>> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("mainframe.db");
    let db = Connection::open(&path)?;
    run_migrations(&db, 39)?;
    db.execute_batch(
        "INSERT INTO projects (id, path, name, created_at, last_opened_at) VALUES ('p', '/menu', 'Menu', 'now', 'now');
         INSERT INTO chats (id, project_id, adapter_id, created_at, updated_at)
         VALUES ('c', 'p', 'claude', 'now', 'now');",
    )
    ?;
    assert!(turn_bookmarks::list(&db, "c").is_err());

    run_migrations(&db, LATEST_VERSION)?;
    turn_bookmarks::insert(
        &db,
        "c",
        Bookmark {
            message_id: "m1".into(),
            excerpt: "Draft a menu".into(),
            turn_time: 1234,
        },
    )?;
    drop(db);

    let reopened = Connection::open(path)?;
    let rows = turn_bookmarks::list(&reopened, "c")?;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].message_id, "m1");
    assert_eq!(rows[0].excerpt, "Draft a menu");
    assert_eq!(rows[0].turn_time, 1234);
    Ok(())
}
