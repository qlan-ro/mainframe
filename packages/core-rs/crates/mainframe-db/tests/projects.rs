#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_types::chat::NO_PROJECT_ID;

use crate::support::{memory_db, new_chat};

#[test]
fn a_worktree_links_to_its_parent_until_the_parent_is_removed() {
    let (db, _) = memory_db();
    let parent = db.projects.create("/main/repo", None).unwrap();
    let child = db
        .projects
        .create("/main/repo/.worktrees/feat", None)
        .unwrap();
    assert_eq!(parent.parent_project_id, Some(None), "regular project");
    let fetched = db.projects.get(&parent.id).unwrap().unwrap();
    assert_eq!(
        fetched.parent_project_id,
        Some(None),
        "regular project via get"
    );

    db.projects
        .set_parent_project(&child.id, &parent.id)
        .unwrap();
    let fetched = db.projects.get(&child.id).unwrap().unwrap();
    assert_eq!(fetched.parent_project_id, Some(Some(parent.id.clone())));

    db.projects.remove(&parent.id).unwrap();
    assert!(db.projects.get(&parent.id).unwrap().is_none());
    let fetched = db.projects.get(&child.id).unwrap().unwrap();
    assert_eq!(
        fetched.parent_project_id,
        Some(None),
        "child survives unlinked"
    );
}

#[test]
fn removing_a_project_deletes_its_chats() {
    let (db, p) = memory_db();
    db.chats.create(&new_chat(&p)).unwrap();
    db.chats.create(&new_chat(&p)).unwrap();

    db.projects.remove(&p).unwrap();

    assert!(db.projects.get(&p).unwrap().is_none());
    assert!(db.chats.list(&p).unwrap().is_empty());
}

#[test]
fn a_removed_folder_gets_its_tasks_back_when_it_is_added_again() {
    let (db, removed) = memory_db();
    db.connection()
        .execute(
            "INSERT INTO todos (id, number, project_id, title, created_at, updated_at)
             VALUES ('t1', 1, ?, 'Ship it', 'c', 'c')",
            [&removed],
        )
        .unwrap();
    db.projects.remove(&removed).unwrap();

    let other = db.projects.create("/other", None).unwrap().id;
    let again = db.projects.create("/project", None).unwrap().id;
    let tasks_of = |project: &str| -> i64 {
        let count = "SELECT count(*) FROM todos WHERE project_id = ?";
        let db = db.connection();
        db.query_row(count, [project], |row| row.get(0)).unwrap()
    };
    assert_eq!((tasks_of(&other), tasks_of(&again)), (0, 1));
}

#[test]
fn a_folder_added_again_does_not_make_up_its_automations_missed_slots() {
    let (db, removed) = memory_db();
    db.connection()
        .execute(
            "INSERT INTO automations (id, name, scope, project_id, definition, created_at, updated_at)
             VALUES ('a1', 'Nightly', 'project', ?, '{}', 1, 1)",
            [&removed],
        )
        .unwrap();
    db.projects.remove(&removed).unwrap();

    let added_at = mainframe_types::time::now_ms();
    db.projects.create("/project", None).unwrap();
    let saved = "SELECT updated_at FROM automations WHERE id = 'a1'";
    let db = db.connection();
    let saved: i64 = db.query_row(saved, [], |row| row.get(0)).unwrap();
    assert!(
        saved >= added_at,
        "a slot due before {saved} counts as missed"
    );
}

#[test]
fn the_hidden_scratch_project_is_never_returned() {
    let (db, p) = memory_db();
    let listed: Vec<String> = db
        .projects
        .list()
        .unwrap()
        .into_iter()
        .map(|p| p.id)
        .collect();
    assert_eq!(listed, vec![p]);
    assert!(db.projects.get(NO_PROJECT_ID).unwrap().is_none(), "get");
    let by_path = db.projects.get_by_path("mainframe:no-project").unwrap();
    assert!(by_path.is_none(), "get_by_path");
}
