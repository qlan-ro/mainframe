#![allow(clippy::unwrap_used, reason = "Test assertions and fixtures")]

use crate::support::{chat_on, memory_db, new_chat};
use mainframe_db::{DatabaseManager, ForkInsert, PendingFork};
use mainframe_types::adapter::ForkSource;

fn store(db: &DatabaseManager, id: &str) -> String {
    db.connection()
        .query_row("SELECT vendor_store FROM chats WHERE id = ?", [id], |row| {
            row.get(0)
        })
        .unwrap()
}

#[test]
fn isolated_and_owner_forks_inherit_the_source_store() {
    let (db, project) = memory_db();
    for source_store in ["owner", "mainframe"] {
        let parent = chat_on(&db, &project, "codex");
        db.connection()
            .execute(
                "UPDATE chats SET vendor_store = ? WHERE id = ?",
                [source_store, &parent.id],
            )
            .unwrap();
        let pending_fork = PendingFork {
            fork_source: ForkSource {
                source_session_id: "synthetic-source".into(),
                resume_path: None,
                last_turn_id: None,
            },
            snapshot_dir: "/snapshots/fork".into(),
            provisional_title: "Fork".into(),
        };
        let fork = db
            .chats
            .create_fork(&ForkInsert {
                parent_chat_id: &parent.id,
                project_id: &project,
                adapter_id: "codex",
                model: None,
                permission_mode: None,
                plan_mode: false,
                effort: None,
                fast: None,
                ultracode: None,
                adaptive_thinking: None,
                worktree_path: None,
                branch_name: None,
                base_branch: None,
                title: None,
                pending_fork: &pending_fork,
                segments: None,
            })
            .unwrap();
        assert_eq!(store(&db, &fork.id), source_store);
    }
}

#[test]
fn newly_created_chats_defer_store_selection() {
    let (db, project) = memory_db();
    let chat = chat_on(&db, &project, "codex");
    assert_eq!(store(&db, &chat.id), "pending");
}

#[test]
fn existing_and_imported_rows_keep_the_owner_store() {
    let (db, project) = memory_db();
    let sql = db.connection();
    sql.execute_batch("ALTER TABLE chats DROP COLUMN vendor_store; PRAGMA user_version=43;")
        .unwrap();
    sql.execute("INSERT INTO chats (id, project_id, adapter_id, status, created_at, updated_at) VALUES ('old', ?, 'codex', 'active', '', '')", [&project]).unwrap();
    mainframe_db::migrations::run_migrations(sql, mainframe_db::migrations::LATEST_VERSION)
        .unwrap();

    let imported = db
        .chats
        .create_imported(&mainframe_types::chat::NewChat {
            adapter_id: "codex".into(),
            ..new_chat(&project)
        })
        .unwrap();

    assert_eq!(store(&db, "old"), "owner");
    assert_eq!(store(&db, &imported.id), "owner");
}
