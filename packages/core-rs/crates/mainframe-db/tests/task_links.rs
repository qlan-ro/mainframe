//! A chat's first message starts the private task it is for, once.
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use mainframe_db::DatabaseManager;
use mainframe_db::migrations::{LATEST_VERSION, run_migrations};
use rusqlite::{Connection, params};

use crate::support::{memory_db, new_chat};

fn add_todo(db: &Connection, id: &str, status: &str) {
    db.execute(
        "INSERT INTO todos (id, number, project_id, title, status, type, created_at, updated_at)
         VALUES (?1, (SELECT COUNT(*) FROM todos) + 1, 'p1', 'T', ?2, 'bug', 'then', 'then')",
        [id, status],
    )
    .unwrap();
}

fn status(db: &Connection, id: &str) -> String {
    let sql = "SELECT status FROM todos WHERE id = ?";
    db.query_row(sql, [id], |row| row.get(0)).unwrap()
}

fn linked_chat(db: &DatabaseManager, project: &str, task: &str) -> String {
    let mut chat = new_chat(project);
    chat.task_key = Some(task.to_owned());
    db.chats.create(&chat).unwrap().id
}

#[test]
fn an_upgrade_leaves_the_tasks_of_chats_under_way_and_still_starts_a_draft_s() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("t.db");
    let old = Connection::open(&path).unwrap();
    run_migrations(&old, 97).unwrap();
    old.execute_batch(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at)
         VALUES ('p1', 'P', '/p1', 'then', 'then');",
    )
    .unwrap();
    for (id, title, session) in [
        ("draft", None, None),
        ("named", Some("Fix it"), None),
        ("initialized", None, Some("native")),
        ("sent", None, Some("active")),
    ] {
        add_todo(&old, id, "open");
        old.execute(
            "INSERT INTO chats (id, adapter_id, project_id, title, claude_session_id, task_key,
                                created_at, updated_at)
             VALUES (?1, 'claude', 'p1', ?2, ?3, 'todo:' || ?1, 'then', 'then')",
            params![id, title, session],
        )
        .unwrap();
    }
    old.execute(
        "UPDATE chats SET total_tokens_output = 3 WHERE id = 'sent'",
        [],
    )
    .unwrap();
    run_migrations(&old, LATEST_VERSION).unwrap();
    drop(old);

    let db = DatabaseManager::open(&path).unwrap();
    let after_a_message = |id: &str| {
        db.chats.start_task(id).unwrap();
        status(db.connection(), id)
    };
    assert_eq!(after_a_message("draft"), "in_progress");
    assert_eq!(after_a_message("named"), "in_progress");
    assert_eq!(after_a_message("initialized"), "in_progress");
    assert_eq!(after_a_message("sent"), "open");
}

#[test]
fn only_an_open_private_task_moves_and_only_the_first_time() {
    let (db, project) = memory_db();
    let sql = db.connection();
    for (id, before, after) in [
        ("open", "open", "in_progress"),
        ("doing", "in_progress", "in_progress"),
        ("done", "done", "done"),
    ] {
        add_todo(sql, id, before);
        let chat = linked_chat(&db, &project, &format!("todo:{id}"));
        let started = db.chats.start_task(&chat).unwrap();
        assert_eq!(status(sql, id), after, "{id}");
        assert_eq!(
            db.chats.get(&chat).unwrap().unwrap().task_started_at,
            started,
            "{id}"
        );
        let touched = "SELECT updated_at <> 'then' FROM todos WHERE id = ?";
        let touched: bool = sql.query_row(touched, [id], |row| row.get(0)).unwrap();
        assert_eq!(touched, id == "open", "{id}");

        let reopen = "UPDATE todos SET status = 'open' WHERE id = ?";
        sql.execute(reopen, [id]).unwrap();
        assert_eq!(db.chats.start_task(&chat).unwrap(), None, "{id}");
        assert_eq!(status(sql, id), "open", "{id}");
    }
    let shared = linked_chat(&db, &project, "issue:p1:i1");
    assert_eq!(db.chats.start_task(&shared).unwrap(), None);
}

#[test]
fn a_link_imported_for_a_chat_under_way_moves_no_task() {
    let (db, project) = memory_db();
    let sql = db.connection();
    for (id, title, after) in [
        ("draft", None, "in_progress"),
        ("named", Some("T"), "in_progress"),
        ("sent", None, "open"),
    ] {
        add_todo(sql, id, "open");
        let chat = db.chats.create(&new_chat(&project)).unwrap().id;
        let name = "UPDATE chats SET title = ?2 WHERE id = ?1";
        sql.execute(name, params![chat, title]).unwrap();
        if id == "sent" {
            sql.execute(
                "UPDATE chat_segments SET first_message_id = 'm' WHERE chat_id = ?",
                [&chat],
            )
            .unwrap();
        }
        let link = [(chat.clone(), format!("todo:{id}"))];
        assert_eq!(db.chats.import_task_keys(&link).unwrap().len(), 1);
        db.chats.start_task(&chat).unwrap();
        assert_eq!(status(sql, id), after, "{id}");
    }
}
