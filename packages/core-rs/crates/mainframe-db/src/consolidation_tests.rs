use super::*;
use tempfile::tempdir;

#[test]
fn import_rolls_back_both_stores_then_retries_once() {
    let dir = tempdir().unwrap();
    let main = dir.path().join("mainframe.db");
    let auto = dir.path().join("automations.db");
    let plugin = dir.path().join("plugins/todos");
    std::fs::create_dir_all(&plugin).unwrap();
    let todos = plugin.join("data.db");
    Connection::open(&auto).unwrap().execute_batch(
        "CREATE TABLE automations(id TEXT,name TEXT,scope TEXT,definition TEXT,created_at INTEGER,updated_at INTEGER);
         INSERT INTO automations VALUES('a','daily','global','{}',1,2);
         CREATE TABLE automation_runs(id TEXT,automation_id TEXT,status TEXT,checkpoint TEXT,started_at INTEGER);
         INSERT INTO automation_runs VALUES('r','a','waiting','{}',42);"
    ).unwrap();
    let source = Connection::open(&todos).unwrap();
    source
        .execute_batch(
            "CREATE TABLE todos(id TEXT,title TEXT,created_at TEXT,updated_at TEXT);
        INSERT INTO todos VALUES('t','one','c','c'),('t','two','d','d')",
        )
        .unwrap();
    let open = || DatabaseManager::new(&main, &main);
    assert!(open().is_err());
    let db = Connection::open(&main).unwrap();
    assert!(!db.table_exists(None, "automations").unwrap());
    source
        .execute("UPDATE todos SET id='u' WHERE title='two'", [])
        .unwrap();
    let db = open().unwrap();
    let sql = db.connection();
    let title: String = sql
        .query_row("SELECT title FROM todos WHERE number=2", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(title, "two");
    assert_eq!(
        sql.execute("DELETE FROM automations WHERE id='a'", [])
            .unwrap(),
        1
    );
    drop(db);
    let db = open().unwrap();
    let count = |db: &Connection| {
        db.query_row("SELECT count(*) FROM automation_runs", [], |r| {
            r.get::<_, usize>(0)
        })
        .unwrap()
    };
    assert_eq!(count(db.connection()), 0);
    assert_eq!(count(&Connection::open(auto).unwrap()), 1);
}

#[test]
fn current_store_keeps_sync_identity_deleted_numbers_and_reservations() {
    let dir = tempdir().unwrap();
    let plugin = dir.path().join("plugins/todos");
    std::fs::create_dir_all(&plugin).unwrap();
    let source = DatabaseManager::open(&plugin.join("data.db")).unwrap();
    source
        .connection()
        .execute_batch(
            "DROP TRIGGER todos_reason_insert; DROP TRIGGER todos_reason_update;
        DROP TRIGGER todos_reopened; DROP INDEX todos_request;
        ALTER TABLE todos DROP COLUMN resolution;
        ALTER TABLE todos DROP COLUMN request_id;
        ALTER TABLE todos DROP COLUMN source;
        ALTER TABLE github_pairs DROP COLUMN base_reason;
        INSERT INTO todos(id,number,project_id,title,dependencies,created_at,updated_at)
        VALUES ('t',7,'p','one','[9]','c','u');
        INSERT INTO github_links(project_id,owner,repo,credential_label,created_at,instance_id)
        VALUES ('p','owner','repo','ref','c','identity');
        INSERT INTO todo_reserved_numbers VALUES('p',123);
        UPDATE todo_numbers SET last_number=42;
        PRAGMA user_version=3;",
        )
        .unwrap();
    let main = dir.path().join("mainframe.db");
    let db = DatabaseManager::new(&main, &main).unwrap();
    let result: String = db
        .connection()
        .query_row(
            "SELECT json_array(t.id,t.dependencies,l.instance_id,n.last_number,r.number)
        FROM todos t JOIN github_links l USING(project_id)
        JOIN todo_numbers n USING(project_id) JOIN todo_reserved_numbers r USING(project_id)",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(result, r#"["t","[9]","identity",42,123]"#);
    db.connection().execute("DELETE FROM todos", []).unwrap();
    assert_eq!(
        source
            .connection()
            .execute("DELETE FROM todos", [])
            .unwrap(),
        1
    );
}
