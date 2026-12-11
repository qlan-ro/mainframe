//! Rows that belong to a chat (migration 43).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::path::Path;

use mainframe_db::DatabaseManager;
use mainframe_db::migrations::run_migrations;
use mainframe_types::chat::{Chat, NewChat};
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};
use rusqlite::Connection;

fn task(parent: &Chat, child: &Chat) -> DelegatedTask {
    DelegatedTask {
        id: format!("task_{}", child.id),
        parent_chat_id: parent.id.clone(),
        child_chat_id: child.id.clone(),
        client_request_id: None,
        title: None,
        role: TaskRole::General,
        status: TaskStatus::Running,
        depth: 1,
        summary: None,
        error: None,
        cancel_reason: None,
        delivery: TaskDelivery::Owed,
        created_at: "1".into(),
        updated_at: "1".into(),
        completed_at: None,
        effort: None,
    }
}

fn chat_in(db: &DatabaseManager, project_id: &str) -> Chat {
    db.chats
        .create(&NewChat {
            project_id: project_id.into(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .unwrap()
}

fn task_ids(db: &DatabaseManager) -> Vec<String> {
    let mut ids: Vec<String> = db
        .delegated_tasks
        .list_nonterminal()
        .unwrap()
        .into_iter()
        .map(|t| t.id)
        .collect();
    ids.sort();
    ids
}

#[test]
fn removing_a_project_drops_the_delegated_tasks_of_its_chats() {
    let db = DatabaseManager::open(Path::new(":memory:")).unwrap();
    let doomed = db.projects.create("/doomed", None).unwrap();
    let kept = db.projects.create("/kept", None).unwrap();
    let doomed_parent = chat_in(&db, &doomed.id);
    let doomed_child = chat_in(&db, &doomed.id);
    let kept_parent = chat_in(&db, &kept.id);
    let kept_child = chat_in(&db, &kept.id);
    let cross_child = chat_in(&db, &kept.id);
    for (parent, child) in [
        (&doomed_parent, &doomed_child),
        (&doomed_parent, &cross_child),
        (&kept_parent, &kept_child),
    ] {
        db.delegated_tasks.insert(&task(parent, child)).unwrap();
    }

    db.projects.remove(&doomed.id).unwrap();

    assert_eq!(task_ids(&db), vec![format!("task_{}", kept_child.id)]);
    assert_eq!(db.delegated_tasks.list_owed().unwrap().len(), 1);
}

#[test]
fn migration_43_prunes_tasks_whose_chats_are_gone() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 42).unwrap();
    db.execute_batch(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at)
           VALUES ('p', 'p', '/p', 'now', 'now');
         INSERT INTO chats (id, adapter_id, project_id, created_at, updated_at)
           VALUES ('a', 'claude', 'p', 'now', 'now'), ('b', 'claude', 'p', 'now', 'now');
         INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, status, depth, created_at, updated_at)
           VALUES ('live', 'a', 'b', 'running', 1, 'now', 'now'),
                  ('no-parent', 'gone', 'a', 'running', 1, 'now', 'now'),
                  ('no-child', 'b', 'gone-too', 'running', 1, 'now', 'now');",
    )
    .unwrap();

    run_migrations(&db, 43).unwrap();

    let ids: Vec<String> = db
        .prepare("SELECT id FROM delegated_tasks ORDER BY id")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(ids, vec!["live".to_string()]);
}

#[test]
fn per_chat_lookups_use_an_index() {
    let db = DatabaseManager::open(Path::new(":memory:")).unwrap();
    for (table, column) in [
        ("chat_handoffs", "chat_id"),
        ("chat_handoffs", "target_segment_id"),
        ("chat_segments", "native_session_ref"),
        ("idle_compaction_commands", "chat_id"),
        ("idle_compaction_queue", "chat_id"),
        ("idle_compaction_provenance", "chat_id"),
    ] {
        let plan: String = db
            .connection()
            .query_row(
                &format!("EXPLAIN QUERY PLAN SELECT * FROM {table} WHERE {column} = 'x'"),
                [],
                |row| row.get(3),
            )
            .unwrap();
        assert!(plan.contains("USING INDEX"), "{table}.{column}: {plan}");
    }
}
