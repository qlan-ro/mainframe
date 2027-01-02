use super::*;
use tempfile::{TempDir, tempdir};

/// A data folder of 2.16, with one task and one automation.
fn old_folder() -> (TempDir, [Connection; 2]) {
    let dir = tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("plugins/todos")).unwrap();
    let todos = Connection::open(dir.path().join("plugins/todos/data.db")).unwrap();
    let sql = "CREATE TABLE todos(id TEXT, title TEXT, created_at TEXT, updated_at TEXT);
        INSERT INTO todos VALUES('t', 'one', '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z')";
    todos.execute_batch(sql).unwrap();
    let automations = Connection::open(dir.path().join("automations.db")).unwrap();
    let sql = "CREATE TABLE automations(id TEXT, name TEXT, scope TEXT, definition TEXT, created_at INTEGER, updated_at INTEGER);
        CREATE TABLE automation_runs(id TEXT, automation_id TEXT, status TEXT, checkpoint TEXT, started_at INTEGER);
        INSERT INTO automations VALUES('a', 'daily', 'global', '{}', 1, 2)";
    automations.execute_batch(sql).unwrap();
    (dir, [todos, automations])
}

fn open(dir: &TempDir) -> DatabaseManager {
    DatabaseManager::open(&dir.path().join("mainframe.db")).unwrap()
}

fn changed(db: &DatabaseManager) -> Vec<&'static str> {
    let found = db.older_stores_changed().unwrap();
    found.iter().map(|store| store.holds).collect()
}

#[test]
fn work_done_in_an_older_version_after_the_import_is_found_with_its_file() {
    let (dir, [todos, automations]) = old_folder();
    let db = open(&dir);
    assert_eq!(changed(&db), [""; 0]);

    let later = "INSERT INTO todos VALUES('u', 'two', '', datetime('now', '+1 minute'))";
    todos.execute(later, []).unwrap();
    let path = dir.path().canonicalize().unwrap();
    let path = path.join("plugins/todos/data.db");
    let holds = "tasks";
    assert_eq!(
        db.older_stores_changed().unwrap(),
        [OlderStore { holds, path }]
    );

    let later = "UPDATE automations SET updated_at = 9000000000000";
    automations.execute(later, []).unwrap();
    assert_eq!(changed(&open(&dir)), ["tasks", "automations"]);
}

/// Versions 2.17 and later imported without writing down when.
#[test]
fn an_edit_after_an_import_without_a_date_is_found_too() {
    for (edited, found) in [(false, vec![]), (true, vec!["tasks"])] {
        let (dir, [todos, automations]) = old_folder();
        // Newer than the edited task, and unchanged since the import.
        let newer = "UPDATE automations SET updated_at = 1772000000000";
        automations.execute(newer, []).unwrap();
        let undo = "ALTER TABLE consolidated_stores DROP COLUMN tasks_imported_at;
            ALTER TABLE consolidated_stores DROP COLUMN automations_imported_at;
            PRAGMA user_version = 122";
        open(&dir).connection().execute_batch(undo).unwrap();
        if edited {
            let edit = "UPDATE todos SET updated_at = '2026-02-01T00:00:00.000Z'";
            todos.execute(edit, []).unwrap();
        }
        assert_eq!(changed(&open(&dir)), found);
    }
}
