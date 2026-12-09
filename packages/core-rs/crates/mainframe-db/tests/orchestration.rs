//! Migration 32 and the agent-provenance queries.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::rc::Rc;

use rusqlite::Connection;

use mainframe_db::migrations::{LATEST_VERSION, run_migrations};
use mainframe_db::{ChatListFilters, ChatsRepository, ProjectsRepository};
use mainframe_types::chat::NewChat;

use crate::support::{memory_db, new_chat};

#[test]
fn the_request_index_is_unique_per_parent_only_when_a_key_is_set() {
    let (db, _) = memory_db();
    let insert = |id: &str, child: &str, key: Option<&str>| {
        db.connection().execute(
            "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, client_request_id, \
             status, depth, created_at, updated_at) VALUES (?, 'parent', ?, ?, 'running', 1, '', '')",
            rusqlite::params![id, child, key],
        )
    };
    insert("t1", "c1", Some("k")).unwrap();
    assert!(insert("t2", "c2", Some("k")).is_err());
    insert("t3", "c3", None).unwrap();
    insert("t4", "c4", None).unwrap();
}

#[test]
fn agent_lineage_is_read_back_and_the_wire_chat_carries_it_flat_without_child_ids() {
    let (db, p) = memory_db();
    let chats = &db.chats;
    let caller = chats.create(&new_chat(&p)).unwrap();
    let launched = chats.create(&new_chat(&p)).unwrap();
    let child = chats.create(&new_chat(&p)).unwrap();

    chats
        .set_agent_lineage(&launched.id, &caller.id, None)
        .unwrap();
    chats
        .set_agent_lineage(&child.id, &caller.id, Some(&caller.id))
        .unwrap();

    let mut launched_row = chats.get(&launched.id).unwrap().unwrap();
    assert_eq!(
        launched_row.orchestration.created_by_chat_id,
        Some(caller.id.clone())
    );
    assert_eq!(launched_row.parent_chat_id.clone().flatten(), None);
    let caller_row = chats.get(&caller.id).unwrap().unwrap();
    assert_eq!(caller_row.orchestration.created_by_chat_id, None);
    let child_row = chats.get(&child.id).unwrap().unwrap();
    assert_eq!(child_row.parent_chat_id, Some(Some(caller.id.clone())));
    let listed = chats.list(&p).unwrap();
    let creators = listed
        .iter()
        .filter(|c| c.orchestration.created_by_chat_id.is_some())
        .count();
    assert_eq!(creators, 2);

    launched_row.orchestration.active_child_ids = vec!["hidden".into()];
    let wire = serde_json::to_value(&launched_row).unwrap();
    assert_eq!(wire["createdByChatId"], caller.id);
    assert!(wire.get("activeChildIds").is_none());
    assert!(wire.get("delegation").is_none());
    let back: mainframe_types::chat::Chat = serde_json::from_value(wire).unwrap();
    assert_eq!(back.orchestration.created_by_chat_id, Some(caller.id));
}

#[test]
fn upgrade_marks_delegates_at_every_depth_and_lists_a_deleted_parents_orphan() {
    let db = Rc::new(Connection::open_in_memory().unwrap());
    run_migrations(&db, 40).unwrap();
    let chats = ChatsRepository::new(Rc::clone(&db));
    let project = ProjectsRepository::new(Rc::clone(&db))
        .create("/project/automation", None)
        .unwrap();
    let new = new_chat(&project.id);
    let root = chats
        .create(&NewChat {
            automation_run_id: Some("run-578".into()),
            ..new_chat(&project.id)
        })
        .unwrap();
    let manual = chats.create(&new).unwrap();
    let delegate = |parent: &str| {
        let child = chats.create(&new).unwrap();
        chats
            .set_agent_lineage(&child.id, parent, Some(parent))
            .unwrap();
        child.id
    };
    let child = delegate(&root.id);
    let grandchild = delegate(&child);
    let manual_child = delegate(&manual.id);
    chats.delete(&manual.id).unwrap();

    run_migrations(&db, LATEST_VERSION).unwrap();

    let listed = || {
        chats
            .list_filtered(&ChatListFilters::default())
            .unwrap()
            .into_iter()
            .map(|chat| chat.id)
            .collect::<Vec<_>>()
    };
    assert_eq!(listed(), vec![manual_child.clone()]);
    for id in [&child, &grandchild] {
        assert_eq!(
            chats.get(id).unwrap().unwrap().automation_run_id.as_deref(),
            Some("run-578")
        );
    }
    assert_eq!(chats.list(&project.id).unwrap().len(), 4);
    chats.delete(&root.id).unwrap();
    let listed = listed();
    assert_eq!(listed.len(), 2);
    assert!(listed.contains(&manual_child));
    assert!(listed.contains(&child));
}
